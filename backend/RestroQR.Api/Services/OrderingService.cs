using Microsoft.EntityFrameworkCore;
using Npgsql;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;

namespace RestroQR.Api.Services;

public class OrderingService(AppDbContext db, Realtime realtime)
{
    private static readonly OrderStatus[] ActiveStatuses =
        [OrderStatus.Pending, OrderStatus.Accepted, OrderStatus.Preparing, OrderStatus.Ready];

    public static decimal Money(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);

    // ---------------- Customer actions ----------------

    public async Task<OrderDto> PlaceOrderAsync(int customerId, PlaceOrderRequest req, CancellationToken ct)
    {
        var settings = await db.GetSettingsAsync(ct);
        if (!settings.IsOrderingOpen) throw AppException.BadRequest("Sorry, we are not taking orders right now.");

        var table = await GetTableByTokenAsync(req.TableToken, ct);

        var ids = req.Items.Select(i => i.MenuItemId).Distinct().ToList();
        var menu = await db.MenuItems.Include(m => m.Variants).Include(m => m.Category)
            .Where(m => ids.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);

        var lines = new List<(int MenuItemId, string Name, string? Variant, decimal Price, int Qty, string? Note)>();
        foreach (var line in req.Items)
        {
            if (!menu.TryGetValue(line.MenuItemId, out var item) || item.IsDeleted || item.Category is { IsActive: false })
                throw AppException.BadRequest("An item in your cart is no longer on the menu. Please refresh.");
            if (!item.IsAvailable)
                throw AppException.BadRequest($"Sorry, \"{item.Name}\" is currently unavailable.");

            // Prices always come from the database, never from the client.
            decimal price = item.Price;
            string? variantName = null;
            if (item.Variants.Count > 0)
            {
                var v = item.Variants.FirstOrDefault(x => x.Id == line.VariantId)
                        ?? throw AppException.BadRequest($"Please choose an option for \"{item.Name}\".");
                price = v.Price;
                variantName = v.Name;
            }
            else if (line.VariantId is not null)
                throw AppException.BadRequest($"\"{item.Name}\" has no options.");

            lines.Add((item.Id, item.Name, variantName, price, line.Quantity, Clean(line.Note)));
        }

        Order BuildOrder()
        {
            var o = new Order { TableId = table.Id, CustomerId = customerId, Note = Clean(req.Note) };
            o.Items.AddRange(lines.Select(l => new OrderItem
            {
                MenuItemId = l.MenuItemId, ItemName = l.Name, VariantName = l.Variant, UnitPrice = l.Price,
                Quantity = l.Qty, LineTotal = Money(l.Price * l.Qty), Note = l.Note,
            }));
            o.Subtotal = o.Items.Sum(i => i.LineTotal);
            return o;
        }

        Order order;

        // Two people at the same table may order at the same moment; the unique index on
        // active sessions guarantees one bill per table, so retry once if we lose the race.
        for (var attempt = 0; ; attempt++)
        {
            var session = await db.Sessions.FirstOrDefaultAsync(s => s.TableId == table.Id && s.Status != SessionStatus.Closed, ct);
            if (session is null)
            {
                session = new TableSession { TableId = table.Id, CustomerId = customerId };
                db.Sessions.Add(session);
            }
            else
            {
                session.CustomerId ??= customerId;
                if (session.Status == SessionStatus.BillRequested) session.Status = SessionStatus.Open;
            }
            order = BuildOrder();
            order.Session = session;
            db.Orders.Add(order);
            try
            {
                await db.SaveChangesAsync(ct);
                break;
            }
            catch (DbUpdateException ex) when (attempt == 0 && ex.InnerException is PostgresException { SqlState: "23505" })
            {
                db.ChangeTracker.Clear();
            }
        }

        var dto = (await db.Orders.AsNoTracking().WithDetails().FirstAsync(o => o.Id == order.Id, ct)).ToDto();
        await realtime.OrderCreated(dto);
        await realtime.TableChanged(table.Id);
        return dto;
    }

    /// <summary>The running bill for whoever is sitting at this table right now.</summary>
    public async Task<BillDto?> GetCurrentTableBillAsync(string tableToken, CancellationToken ct)
    {
        var table = await GetTableByTokenAsync(tableToken, ct);
        var sessionId = await db.Sessions.Where(s => s.TableId == table.Id && s.Status != SessionStatus.Closed)
            .Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
        if (sessionId is null) return null;
        var bill = await GetBillAsync(sessionId.Value, ct);
        // Do not expose phone numbers on the customer-facing bill.
        return bill with
        {
            CustomerPhone = null,
            Orders = bill.Orders.Select(o => o with { CustomerPhone = null }).ToList(),
        };
    }

    public async Task RequestBillAsync(string tableToken, CancellationToken ct)
    {
        var table = await GetTableByTokenAsync(tableToken, ct);
        var session = await db.Sessions.FirstOrDefaultAsync(s => s.TableId == table.Id && s.Status != SessionStatus.Closed, ct)
                      ?? throw AppException.BadRequest("You haven't ordered anything yet.");
        session.Status = SessionStatus.BillRequested;
        await db.SaveChangesAsync(ct);
        await realtime.BillRequested(table.Id, table.Number, session.Id);
        await realtime.TableChanged(table.Id);
    }

    public async Task CallWaiterAsync(string tableToken, string? customerName, CancellationToken ct)
    {
        var table = await GetTableByTokenAsync(tableToken, ct);
        await realtime.WaiterCalled(table.Id, table.Number, customerName);
    }

    // ---------------- Staff actions ----------------

    public async Task<List<OrderDto>> GetOrdersAsync(bool activeOnly, DateTime? sinceUtc, CancellationToken ct)
    {
        var q = db.Orders.AsNoTracking().WithDetails();
        if (activeOnly) q = q.Where(o => ActiveStatuses.Contains(o.Status));
        if (sinceUtc is not null) q = q.Where(o => o.CreatedAt >= sinceUtc);
        var list = await q.OrderByDescending(o => o.CreatedAt).Take(500).ToListAsync(ct);
        return list.Select(o => o.ToDto()).ToList();
    }

    public async Task<OrderDto> UpdateOrderStatusAsync(int orderId, OrderStatus status, CancellationToken ct)
    {
        var order = await db.Orders.Include(o => o.Session).FirstOrDefaultAsync(o => o.Id == orderId, ct)
                    ?? throw AppException.NotFound("Order");
        if (order.Session!.Status == SessionStatus.Closed)
            throw AppException.BadRequest("This bill is already closed.");
        if (order.Status == OrderStatus.Cancelled)
            throw AppException.BadRequest("Cancelled orders cannot be changed.");

        order.Status = status;
        order.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        var dto = (await db.Orders.AsNoTracking().WithDetails().FirstAsync(o => o.Id == orderId, ct)).ToDto();
        await realtime.OrderUpdated(dto);
        await realtime.TableChanged(order.TableId);
        return dto;
    }

    public async Task<List<TableStatusDto>> GetTableStatusesAsync(CancellationToken ct)
    {
        var tables = await db.Tables.AsNoTracking().OrderBy(t => t.Number).ToListAsync(ct);
        var sessions = await db.Sessions.AsNoTracking()
            .Where(s => s.Status != SessionStatus.Closed)
            .Select(s => new
            {
                s.Id, s.TableId, s.Status, s.OpenedAt, CustomerName = s.Customer != null ? s.Customer.Name : null,
                Running = s.Orders.Where(o => o.Status != OrderStatus.Cancelled).Sum(o => (decimal?)o.Subtotal) ?? 0,
                Active = s.Orders.Count(o => ActiveStatuses.Contains(o.Status)),
            }).ToListAsync(ct);

        return tables.Select(t =>
        {
            var s = sessions.FirstOrDefault(x => x.TableId == t.Id);
            return new TableStatusDto(t.Id, t.Number, t.Label, t.Capacity, t.IsActive, s?.Id, s?.Status, s?.CustomerName,
                s?.Running ?? 0, s?.Active ?? 0, s?.OpenedAt);
        }).ToList();
    }

    public async Task<BillDto> GetBillAsync(int sessionId, CancellationToken ct)
    {
        var s = await db.Sessions.AsNoTracking()
                    .Include(x => x.Table).Include(x => x.Customer)
                    .Include(x => x.Orders).ThenInclude(o => o.Items)
                    .Include(x => x.Orders).ThenInclude(o => o.Customer)
                    .AsSplitQuery()
                    .FirstOrDefaultAsync(x => x.Id == sessionId, ct)
                ?? throw AppException.NotFound("Bill");
        var settings = await db.GetSettingsAsync(ct);

        foreach (var o in s.Orders) o.Table = s.Table;
        var orders = s.Orders.OrderBy(o => o.CreatedAt).Select(o => o.ToDto()).ToList();

        if (s.Status == SessionStatus.Closed)
        {
            // Closed bills are frozen: show the stored amounts, never recompute.
            var taxPct = s.Subtotal == 0 ? settings.TaxPercent : Math.Round(s.TaxAmount * 100 / s.Subtotal, 2);
            var scPct = s.Subtotal == 0 ? settings.ServiceChargePercent : Math.Round(s.ServiceCharge * 100 / s.Subtotal, 2);
            return new BillDto(s.Id, s.TableId, s.Table!.Number, s.Status, s.CustomerId, s.Customer?.Name, s.Customer?.Phone,
                s.OpenedAt, s.ClosedAt, s.BillNumber, s.Subtotal, taxPct, s.TaxAmount, scPct, s.ServiceCharge,
                s.Discount, s.Total, s.PaymentMethod, orders);
        }

        var (subtotal, tax, service, total) = Compute(s.Orders, settings, 0);
        return new BillDto(s.Id, s.TableId, s.Table!.Number, s.Status, s.CustomerId, s.Customer?.Name, s.Customer?.Phone,
            s.OpenedAt, null, null, subtotal, settings.TaxPercent, tax, settings.ServiceChargePercent, service,
            0, total, null, orders);
    }

    public async Task<BillDto> CloseBillAsync(int sessionId, CloseBillRequest req, CancellationToken ct)
    {
        var s = await db.Sessions.Include(x => x.Orders).Include(x => x.Customer).Include(x => x.Table)
                    .FirstOrDefaultAsync(x => x.Id == sessionId, ct)
                ?? throw AppException.NotFound("Bill");
        if (s.Status == SessionStatus.Closed) throw AppException.BadRequest("This bill is already closed.");

        var settings = await db.GetSettingsAsync(ct);
        var (subtotal, tax, service, _) = Compute(s.Orders, settings, 0);
        if (req.Discount > subtotal + tax + service) throw AppException.BadRequest("Discount cannot be more than the bill.");

        var now = DateTime.UtcNow;
        s.Subtotal = subtotal;
        s.TaxAmount = tax;
        s.ServiceCharge = service;
        s.Discount = Money(req.Discount);
        s.Total = Money(subtotal + tax + service - s.Discount);
        s.Status = SessionStatus.Closed;
        s.ClosedAt = now;
        s.PaymentMethod = req.PaymentMethod;
        s.BillNumber = $"B{TimeHelper.ToLocal(now, settings.TimeZone):yyMMdd}-{s.Id}";

        // Anything still in progress is treated as served once the table pays.
        foreach (var o in s.Orders.Where(o => ActiveStatuses.Contains(o.Status)))
        {
            o.Status = OrderStatus.Served;
            o.UpdatedAt = now;
        }

        if (s.Total > 0)
        {
            db.Payments.Add(new Payment { SessionId = s.Id, Method = req.PaymentMethod, Amount = s.Total, Gateway = "manual" });
            if (s.Customer is not null)
            {
                s.Customer.VisitCount += 1;
                s.Customer.TotalSpent += s.Total;
                s.Customer.LastVisitAt = now;
            }
        }

        await db.SaveChangesAsync(ct);
        await realtime.TableChanged(s.TableId);
        return await GetBillAsync(s.Id, ct);
    }

    // ---------------- Helpers ----------------

    private static (decimal subtotal, decimal tax, decimal service, decimal total) Compute(
        IEnumerable<Order> orders, RestaurantSettings settings, decimal discount)
    {
        var subtotal = orders.Where(o => o.Status != OrderStatus.Cancelled).Sum(o => o.Subtotal);
        var tax = Money(subtotal * settings.TaxPercent / 100m);
        var service = Money(subtotal * settings.ServiceChargePercent / 100m);
        return (subtotal, tax, service, Money(subtotal + tax + service - discount));
    }

    private async Task<DiningTable> GetTableByTokenAsync(string token, CancellationToken ct) =>
        await db.Tables.AsNoTracking().FirstOrDefaultAsync(t => t.QrToken == token && t.IsActive, ct)
        ?? throw AppException.NotFound("Table");

    private static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
}

public static class TimeHelper
{
    public static TimeZoneInfo Zone(string id)
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById(id); }
        catch { return TimeZoneInfo.Utc; }
    }

    public static DateTime ToLocal(DateTime utc, string zoneId) =>
        TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), Zone(zoneId));

    /// <summary>UTC instant at local midnight of the given date in the restaurant's time zone.</summary>
    public static DateTime LocalDateStartUtc(DateOnly date, string zoneId) =>
        TimeZoneInfo.ConvertTimeToUtc(date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified), Zone(zoneId));

    public static DateOnly Today(string zoneId) => DateOnly.FromDateTime(ToLocal(DateTime.UtcNow, zoneId));
}
