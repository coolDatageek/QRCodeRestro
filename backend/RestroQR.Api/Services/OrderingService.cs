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

        var ids = req.Items.Where(i => i.MenuItemId is not null).Select(i => i.MenuItemId!.Value).Distinct().ToList();
        var menu = await db.MenuItems.Include(m => m.Variants).Include(m => m.Category)
            .Where(m => ids.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
        var offerIds = req.Items.Where(i => i.OfferId is not null).Select(i => i.OfferId!.Value).Distinct().ToList();
        var offers = offerIds.Count == 0 ? [] : await db.Offers.AsNoTracking()
            .Include(o => o.Items).ThenInclude(i => i.MenuItem).ThenInclude(m => m!.Variants)
            .Where(o => offerIds.Contains(o.Id)).AsSplitQuery().ToDictionaryAsync(o => o.Id, ct);

        var lines = new List<(int? MenuItemId, int? OfferId, string Name, string? Variant, decimal Price, int Qty, string? Note)>();
        foreach (var line in req.Items)
        {
            if (line.OfferId is not null)
            {
                // Combo: price and contents always come from the database.
                if (!offers.TryGetValue(line.OfferId.Value, out var offer))
                    throw AppException.BadRequest("A combo in your cart is no longer available. Please refresh.");
                var offerInfo = OfferService.ToDto(offer, DateTime.UtcNow);
                if (!offerInfo.IsOrderable)
                    throw AppException.BadRequest(offerInfo.State == "Upcoming" ? $"\"{offer.Title}\" hasn't started yet."
                        : $"Sorry, \"{offer.Title}\" is not available right now.");
                var contents = string.Join(", ", offerInfo.Items.Select(i => $"{i.Quantity}× {i.Name}{(i.VariantName is null ? "" : $" ({i.VariantName})")}"));
                var comboNote = $"Combo: {contents}";
                if (!string.IsNullOrWhiteSpace(line.Note)) comboNote += $" | {line.Note.Trim()}";
                lines.Add((null, offer.Id, offer.Title, "Combo", offer.Price!.Value, line.Quantity, comboNote.Length > 200 ? comboNote[..200] : comboNote));
                continue;
            }
            if (line.MenuItemId is null) throw AppException.BadRequest("Invalid item in cart.");

            if (!menu.TryGetValue(line.MenuItemId.Value, out var item) || item.IsDeleted || item.Category is { IsActive: false })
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

            lines.Add((item.Id, null, item.Name, variantName, price, line.Quantity, Clean(line.Note)));
        }

        Order BuildOrder()
        {
            var o = new Order { TableId = table.Id, CustomerId = customerId, Note = Clean(req.Note) };
            o.Items.AddRange(lines.Select(l => new OrderItem
            {
                MenuItemId = l.MenuItemId, OfferId = l.OfferId, ItemName = l.Name, VariantName = l.Variant, UnitPrice = l.Price,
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
        var session = await db.Sessions.Include(s => s.Customer).FirstOrDefaultAsync(s => s.TableId == table.Id && s.Status != SessionStatus.Closed, ct)
                      ?? throw AppException.BadRequest("You haven't ordered anything yet.");
        session.Status = SessionStatus.BillRequested;
        await db.SaveChangesAsync(ct);
        await realtime.BillRequested(table.Id, table.Number, session.Id, session.Customer?.Name);
        await realtime.TableChanged(table.Id);
    }

    public async Task CallWaiterAsync(string tableToken, string? customerName, CancellationToken ct)
    {
        var table = await GetTableByTokenAsync(tableToken, ct);
        // If the caller hasn't entered their name on this phone, use the name on the table's open bill.
        customerName ??= await db.Sessions.Where(s => s.TableId == table.Id && s.Status != SessionStatus.Closed && s.Customer != null)
            .Select(s => s.Customer!.Name).FirstOrDefaultAsync(ct);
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
                s.Discount, s.Total, s.PaymentMethod, s.PaymentStatus, orders, s.ShareToken);
        }

        var (subtotal, tax, service, total) = Compute(s.Orders, settings, 0);
        return new BillDto(s.Id, s.TableId, s.Table!.Number, s.Status, s.CustomerId, s.Customer?.Name, s.Customer?.Phone,
            s.OpenedAt, null, null, subtotal, settings.TaxPercent, tax, settings.ServiceChargePercent, service,
            0, total, null, s.PaymentStatus, orders, s.ShareToken);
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
        if (req.PaymentStatus == BillPaymentStatus.Refunded) throw AppException.BadRequest("A new bill can be Paid, Pending or Cancelled.");
        if (req.PaymentStatus == BillPaymentStatus.Paid && req.PaymentMethod is null) throw AppException.BadRequest("Choose how the customer paid.");

        var now = DateTime.UtcNow;
        s.Subtotal = subtotal;
        s.TaxAmount = tax;
        s.ServiceCharge = service;
        s.Discount = Money(req.Discount);
        s.Total = Money(subtotal + tax + service - s.Discount);
        s.Status = SessionStatus.Closed;
        s.ClosedAt = now;
        s.PaymentMethod = req.PaymentStatus == BillPaymentStatus.Paid ? req.PaymentMethod : null;
        s.PaymentStatus = req.PaymentStatus;
        s.BillNumber = $"B{TimeHelper.ToLocal(now, settings.TimeZone):yyMMdd}-{s.Id}";

        // Closing a bill: unfinished orders are served; cancelling a bill cancels them.
        var cancelling = req.PaymentStatus == BillPaymentStatus.Cancelled;
        foreach (var o in s.Orders.Where(o => ActiveStatuses.Contains(o.Status)))
        {
            o.Status = cancelling ? OrderStatus.Cancelled : OrderStatus.Served;
            o.UpdatedAt = now;
        }

        if (s.Total > 0 && s.Customer is not null && !cancelling)
        {
            s.Customer.VisitCount += 1;
            s.Customer.LastVisitAt = now;
        }
        if (s.PaymentStatus == BillPaymentStatus.Paid) RecordPaid(s, req.PaymentMethod!.Value);

        await db.SaveChangesAsync(ct);
        await realtime.TableChanged(s.TableId);
        return await GetBillAsync(s.Id, ct);
    }

    /// <summary>Owner changes a closed bill's payment status (e.g. Pending → Paid when the customer pays later).</summary>
    public async Task<BillDto> UpdatePaymentAsync(int sessionId, UpdatePaymentRequest req, CancellationToken ct)
    {
        var s = await db.Sessions.Include(x => x.Customer).Include(x => x.Payments).FirstOrDefaultAsync(x => x.Id == sessionId, ct)
                ?? throw AppException.NotFound("Bill");
        if (s.Status != SessionStatus.Closed) throw AppException.BadRequest("Close the bill first, then set its payment status.");
        if (req.Status == s.PaymentStatus && (req.Status != BillPaymentStatus.Paid || req.Method == s.PaymentMethod))
            return await GetBillAsync(s.Id, ct);

        var wasPaid = s.PaymentStatus == BillPaymentStatus.Paid;
        var wasCancelled = s.PaymentStatus == BillPaymentStatus.Cancelled;
        // Cancelled bills are not a visit; un-cancelling one counts it again.
        if (s.Customer is not null && s.Total > 0)
        {
            if (req.Status == BillPaymentStatus.Cancelled && !wasCancelled) s.Customer.VisitCount = Math.Max(0, s.Customer.VisitCount - 1);
            if (req.Status != BillPaymentStatus.Cancelled && wasCancelled) s.Customer.VisitCount += 1;
        }
        if (req.Status == BillPaymentStatus.Paid)
        {
            var method = req.Method ?? s.PaymentMethod ?? throw AppException.BadRequest("Choose how the customer paid.");
            if (wasPaid)
            {
                s.PaymentMethod = method; // just correcting the method
                foreach (var p in s.Payments.Where(p => p.Status == PaymentStatus.Succeeded)) p.Method = method;
            }
            else RecordPaid(s, method);
        }
        else
        {
            if (req.Status == BillPaymentStatus.Refunded && !wasPaid) throw AppException.BadRequest("Only a paid bill can be refunded.");
            if (wasPaid && s.Customer is not null) s.Customer.TotalSpent = Math.Max(0, s.Customer.TotalSpent - s.Total);
            // Cancelling a paid bill means the money went back, like a refund.
            foreach (var p in s.Payments.Where(p => p.Status == PaymentStatus.Succeeded))
                p.Status = req.Status is BillPaymentStatus.Refunded or BillPaymentStatus.Cancelled ? PaymentStatus.Refunded : PaymentStatus.Failed;
            if (req.Status is BillPaymentStatus.Pending or BillPaymentStatus.Cancelled) s.PaymentMethod = null;
        }
        s.PaymentStatus = req.Status;
        await db.SaveChangesAsync(ct);
        await realtime.TableChanged(s.TableId);
        return await GetBillAsync(s.Id, ct);
    }

    public async Task<PagedResult<BillListItem>> GetBillHistoryAsync(BillPaymentStatus? status, string? search, int page, int pageSize, CancellationToken ct)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var q = db.Sessions.AsNoTracking().Where(s => s.Status == SessionStatus.Closed && s.Total > 0);
        if (status is not null) q = q.Where(s => s.PaymentStatus == status);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var t = search.Trim().ToLower();
            q = q.Where(s => (s.BillNumber != null && s.BillNumber.ToLower().Contains(t))
                             || (s.Customer != null && (s.Customer.Name.ToLower().Contains(t) || s.Customer.Phone.Contains(t))));
        }
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(s => s.ClosedAt).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(s => new BillListItem(s.Id, s.BillNumber, s.Table!.Number, s.Customer != null ? s.Customer.Name : null,
                s.Customer != null ? s.Customer.Phone : null, s.OpenedAt, s.ClosedAt, s.Total, s.PaymentMethod, s.PaymentStatus))
            .ToListAsync(ct);
        return new PagedResult<BillListItem>(items, total, page, pageSize);
    }

    /// <summary>The customer-facing invoice, opened by its secret link. Works for running and closed bills.</summary>
    public async Task<InvoiceDto> GetInvoiceAsync(string shareToken, CancellationToken ct)
    {
        var id = await db.Sessions.Where(s => s.ShareToken == shareToken).Select(s => (int?)s.Id).FirstOrDefaultAsync(ct)
                 ?? throw AppException.NotFound("Bill");
        var bill = await GetBillAsync(id, ct);
        var st = await db.GetSettingsAsync(ct);

        // One line per dish/option/price, merged across all orders of the sitting.
        var lines = bill.Orders.Where(o => o.Status != OrderStatus.Cancelled).SelectMany(o => o.Items)
            .GroupBy(i => new { i.ItemName, i.VariantName, i.UnitPrice })
            .Select(g => new InvoiceLine(g.Key.ItemName, g.Key.VariantName, g.Sum(i => i.Quantity), g.Key.UnitPrice, g.Sum(i => i.LineTotal)))
            .ToList();
        var cgst = Money(bill.TaxAmount / 2);
        return new InvoiceDto(
            new InvoiceRestaurant(st.Name, st.Address, st.Phone, st.GstNumber, st.LogoUrl, st.CurrencySymbol, st.BillFooter),
            bill.BillNumber, bill.Status == SessionStatus.Closed, bill.Status, bill.PaymentStatus, bill.PaymentMethod,
            bill.TableNumber, bill.CustomerName, MaskPhone(bill.CustomerPhone), bill.OpenedAt, bill.ClosedAt, st.TimeZone,
            lines, lines.Sum(l => l.Quantity), bill.Subtotal, bill.TaxPercent, cgst, bill.TaxAmount - cgst,
            bill.ServiceChargePercent, bill.ServiceCharge, bill.Discount, bill.Total, bill.ShareToken);
    }

    /// <summary>All bills of the signed-in customer, newest first.</summary>
    public Task<List<MyBillItem>> GetCustomerBillsAsync(int customerId, CancellationToken ct) =>
        db.Sessions.AsNoTracking()
            .Where(s => s.CustomerId == customerId && s.Orders.Any())
            .OrderByDescending(s => s.OpenedAt).Take(50)
            .Select(s => new MyBillItem(s.ShareToken, s.BillNumber, s.Table!.Number, s.OpenedAt, s.ClosedAt,
                s.Status == SessionStatus.Closed ? s.Total : s.Orders.Where(o => o.Status != OrderStatus.Cancelled).Sum(o => o.Subtotal),
                s.Status, s.PaymentStatus))
            .ToListAsync(ct);

    private static string? MaskPhone(string? p) => p is { Length: >= 10 } ? $"{p[..2]}XXXXX{p[^3..]}" : p;

    private void RecordPaid(TableSession s, PaymentMethod method)
    {
        s.PaymentMethod = method;
        if (s.Total <= 0) return;
        db.Payments.Add(new Payment { SessionId = s.Id, Method = method, Amount = s.Total, Gateway = "manual" });
        if (s.Customer is not null) s.Customer.TotalSpent += s.Total;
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
