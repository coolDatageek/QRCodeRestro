using System.Globalization;
using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;

namespace RestroQR.Api.Services;

/// <summary>
/// Sales dashboard numbers.
/// Money figures come from closed (paid) bills; item popularity comes from non-cancelled orders placed in the range.
/// All grouping (day, hour, weekday) uses the restaurant's local time zone.
/// </summary>
public class AnalyticsService(AppDbContext db)
{
    public async Task<SalesReport> GetSalesReportAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (to < from) (from, to) = (to, from);
        var settings = await db.GetSettingsAsync(ct);
        var tz = settings.TimeZone;
        var zone = TimeHelper.Zone(tz);

        var startUtc = TimeHelper.LocalDateStartUtc(from, tz);
        var endUtc = TimeHelper.LocalDateStartUtc(to.AddDays(1), tz);

        var bills = await LoadBillsAsync(startUtc, endUtc, ct);
        var orders = await db.Orders.AsNoTracking()
            .Where(o => o.CreatedAt >= startUtc && o.CreatedAt < endUtc)
            .Select(o => new { o.Id, o.Status, o.CreatedAt, o.Subtotal })
            .ToListAsync(ct);
        var lines = await db.OrderItems.AsNoTracking()
            .Where(i => db.Orders.Any(o => o.Id == i.OrderId && o.CreatedAt >= startUtc && o.CreatedAt < endUtc && o.Status != OrderStatus.Cancelled))
            .Select(i => new
            {
                // Combos have no dish: group them by a negative offer id under a "Combos" category.
                MenuItemId = i.MenuItemId ?? -(i.OfferId ?? 0), i.OrderId, i.Quantity, i.LineTotal,
                Name = i.MenuItem != null ? i.MenuItem.Name : i.ItemName,
                Category = i.MenuItem != null ? i.MenuItem.Category!.Name : "Combos",
            })
            .ToListAsync(ct);

        var kpis = await BuildKpisAsync(bills, orders.Count(o => o.Status != OrderStatus.Cancelled),
            orders.Count(o => o.Status == OrderStatus.Cancelled), lines.Sum(l => l.Quantity), startUtc, endUtc, ct);

        // Previous period of the same length, for "vs previous" comparisons.
        var days = to.DayNumber - from.DayNumber + 1;
        var prevStart = TimeHelper.LocalDateStartUtc(from.AddDays(-days), tz);
        var prevBills = await LoadBillsAsync(prevStart, startUtc, ct);
        var prevOrders = await db.Orders.AsNoTracking().Where(o => o.CreatedAt >= prevStart && o.CreatedAt < startUtc)
            .GroupBy(o => o.Status == OrderStatus.Cancelled).Select(g => new { Cancelled = g.Key, Count = g.Count() }).ToListAsync(ct);
        var prevItems = await db.OrderItems.AsNoTracking()
            .Where(i => db.Orders.Any(o => o.Id == i.OrderId && o.CreatedAt >= prevStart && o.CreatedAt < startUtc && o.Status != OrderStatus.Cancelled))
            .SumAsync(i => (int?)i.Quantity, ct) ?? 0;
        var prevKpis = await BuildKpisAsync(prevBills,
            prevOrders.Where(x => !x.Cancelled).Sum(x => x.Count), prevOrders.Where(x => x.Cancelled).Sum(x => x.Count),
            prevItems, prevStart, startUtc, ct);

        // ---- Revenue trend (auto granularity) ----
        var granularity = days <= 31 ? "day" : days <= 183 ? "week" : "month";
        var localBills = bills.Select(b => new { b.Total, Local = TimeZoneInfo.ConvertTimeFromUtc(b.ClosedAt, zone) }).ToList();
        var trend = new List<TimePoint>();
        if (granularity == "day")
        {
            for (var d = from; d <= to; d = d.AddDays(1))
            {
                var inDay = localBills.Where(b => DateOnly.FromDateTime(b.Local) == d).ToList();
                trend.Add(new TimePoint(d.ToString("dd MMM", CultureInfo.InvariantCulture), inDay.Sum(b => b.Total), inDay.Count));
            }
        }
        else if (granularity == "week")
        {
            for (var d = from; d <= to; d = d.AddDays(7))
            {
                var end = d.AddDays(6) > to ? to : d.AddDays(6);
                var inWeek = localBills.Where(b => { var x = DateOnly.FromDateTime(b.Local); return x >= d && x <= end; }).ToList();
                trend.Add(new TimePoint(d.ToString("dd MMM", CultureInfo.InvariantCulture), inWeek.Sum(b => b.Total), inWeek.Count));
            }
        }
        else
        {
            for (var m = new DateOnly(from.Year, from.Month, 1); m <= to; m = m.AddMonths(1))
            {
                var inMonth = localBills.Where(b => b.Local.Year == m.Year && b.Local.Month == m.Month).ToList();
                trend.Add(new TimePoint(m.ToString("MMM yy", CultureInfo.InvariantCulture), inMonth.Sum(b => b.Total), inMonth.Count));
            }
        }

        // ---- Hour of day & weekday (by when orders were placed) ----
        var activeOrders = orders.Where(o => o.Status != OrderStatus.Cancelled)
            .Select(o => new { o.Subtotal, Local = TimeZoneInfo.ConvertTimeFromUtc(o.CreatedAt, zone) }).ToList();
        var byHour = Enumerable.Range(0, 24).Select(h =>
        {
            var x = activeOrders.Where(o => o.Local.Hour == h).ToList();
            return new HourPoint(h, x.Sum(o => o.Subtotal), x.Count);
        }).ToList();
        DayOfWeek[] week = [DayOfWeek.Monday, DayOfWeek.Tuesday, DayOfWeek.Wednesday, DayOfWeek.Thursday, DayOfWeek.Friday, DayOfWeek.Saturday, DayOfWeek.Sunday];
        var byWeekday = week.Select(d =>
        {
            var x = activeOrders.Where(o => o.Local.DayOfWeek == d).ToList();
            return new WeekdayPoint(d.ToString()[..3], x.Sum(o => o.Subtotal), x.Count);
        }).ToList();

        // ---- Items & categories ----
        var itemPerf = lines.GroupBy(l => l.MenuItemId)
            .Select(g => new ItemPerformance(g.Key, g.First().Name, g.First().Category, g.Sum(x => x.Quantity), g.Sum(x => x.LineTotal),
                g.Select(x => x.OrderId).Distinct().Count()))
            .ToList();
        var top = itemPerf.OrderByDescending(i => i.Quantity).ThenByDescending(i => i.Revenue).Take(10).ToList();
        var least = itemPerf.OrderBy(i => i.Quantity).ThenBy(i => i.Revenue).Take(10).ToList();

        var orderedIds = itemPerf.Select(i => i.MenuItemId).ToHashSet();
        var never = (await db.MenuItems.AsNoTracking().Where(m => !m.IsDeleted)
                .Select(m => new { m.Id, m.Name, Category = m.Category!.Name }).ToListAsync(ct))
            .Where(m => !orderedIds.Contains(m.Id))
            .Select(m => new ItemPerformance(m.Id, m.Name, m.Category, 0, 0, 0)).ToList();

        var byCategory = lines.GroupBy(l => l.Category)
            .Select(g => new CategoryPerformance(g.Key, g.Sum(x => x.Quantity), g.Sum(x => x.LineTotal)))
            .OrderByDescending(c => c.Revenue).ToList();

        // ---- Tables, payment methods, customers ----
        var byTable = bills.GroupBy(b => b.TableNumber)
            .Select(g => new TablePerformance(g.Key, g.Count(), g.Sum(b => b.Total)))
            .OrderByDescending(t => t.Revenue).ToList();

        var byPayment = bills.GroupBy(b => b.PaymentMethod?.ToString() ?? "Unknown")
            .Select(g => new PaymentBreakdown(g.Key, g.Count(), g.Sum(b => b.Total)))
            .OrderByDescending(p => p.Amount).ToList();

        var topCustomerStats = bills.Where(b => b.CustomerId != null).GroupBy(b => b.CustomerId!.Value)
            .Select(g => new { Id = g.Key, Visits = g.Count(), Spent = g.Sum(b => b.Total) })
            .OrderByDescending(x => x.Spent).Take(10).ToList();
        var topIds = topCustomerStats.Select(x => x.Id).ToList();
        var customerInfo = await db.Customers.AsNoTracking().Where(c => topIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, ct);
        var topCustomers = topCustomerStats
            .Where(x => customerInfo.ContainsKey(x.Id))
            .Select(x => new TopCustomer(x.Id, customerInfo[x.Id].Name, customerInfo[x.Id].Phone, x.Visits, x.Spent)).ToList();

        return new SalesReport(from, to, granularity, kpis, prevKpis, trend, byHour, byWeekday,
            top, least, never, byCategory, byTable, byPayment, topCustomers);
    }

    public async Task<LiveSnapshot> GetLiveSnapshotAsync(CancellationToken ct)
    {
        var settings = await db.GetSettingsAsync(ct);
        var startUtc = TimeHelper.LocalDateStartUtc(TimeHelper.Today(settings.TimeZone), settings.TimeZone);

        var todayBills = await db.Sessions.AsNoTracking()
            .Where(s => s.Status == SessionStatus.Closed && s.PaymentStatus == BillPaymentStatus.Paid && s.ClosedAt >= startUtc)
            .GroupBy(_ => 1).Select(g => new { Sum = g.Sum(s => s.Total), Count = g.Count() }).FirstOrDefaultAsync(ct);
        var todayOrders = await db.Orders.CountAsync(o => o.CreatedAt >= startUtc && o.Status != OrderStatus.Cancelled, ct);
        var statusCounts = await db.Orders.AsNoTracking()
            .Where(o => o.Status == OrderStatus.Pending || o.Status == OrderStatus.Accepted || o.Status == OrderStatus.Preparing || o.Status == OrderStatus.Ready)
            .GroupBy(o => o.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
        var openSessions = await db.Sessions.AsNoTracking().Where(s => s.Status != SessionStatus.Closed)
            .Select(s => s.Orders.Where(o => o.Status != OrderStatus.Cancelled).Sum(o => (decimal?)o.Subtotal) ?? 0).ToListAsync(ct);
        var totalTables = await db.Tables.CountAsync(t => t.IsActive, ct);

        int C(OrderStatus s) => statusCounts.FirstOrDefault(x => x.Key == s)?.Count ?? 0;
        return new LiveSnapshot(todayBills?.Sum ?? 0, todayBills?.Count ?? 0, todayOrders, openSessions.Count, totalTables,
            C(OrderStatus.Pending), C(OrderStatus.Accepted) + C(OrderStatus.Preparing), C(OrderStatus.Ready), openSessions.Sum());
    }

    // ---------------- helpers ----------------

    private record BillRow(int Id, int TableNumber, int? CustomerId, DateTime ClosedAt, decimal Subtotal, decimal Tax,
        decimal Service, decimal Discount, decimal Total, PaymentMethod? PaymentMethod);

    private Task<List<BillRow>> LoadBillsAsync(DateTime startUtc, DateTime endUtc, CancellationToken ct) =>
        db.Sessions.AsNoTracking()
            .Where(s => s.Status == SessionStatus.Closed && s.PaymentStatus == BillPaymentStatus.Paid
                        && s.ClosedAt >= startUtc && s.ClosedAt < endUtc && s.Total > 0)
            .Select(s => new BillRow(s.Id, s.Table!.Number, s.CustomerId, s.ClosedAt!.Value, s.Subtotal, s.TaxAmount,
                s.ServiceCharge, s.Discount, s.Total, s.PaymentMethod))
            .ToListAsync(ct);

    private async Task<SalesKpis> BuildKpisAsync(List<BillRow> bills, int orders, int cancelled, int itemsSold,
        DateTime periodStartUtc, DateTime periodEndUtc, CancellationToken ct)
    {
        var pending = await db.Sessions.AsNoTracking()
            .Where(s => s.Status == SessionStatus.Closed && s.PaymentStatus == BillPaymentStatus.Pending
                        && s.ClosedAt >= periodStartUtc && s.ClosedAt < periodEndUtc && s.Total > 0)
            .GroupBy(_ => 1).Select(g => new { Sum = g.Sum(s => s.Total), Count = g.Count() }).FirstOrDefaultAsync(ct);
        var customerIds = bills.Where(b => b.CustomerId != null).Select(b => b.CustomerId!.Value).Distinct().ToList();
        // A customer is "new" in this period if they had no paid bill before it started.
        var returning = await db.Sessions.AsNoTracking()
            .Where(s => s.CustomerId != null && customerIds.Contains(s.CustomerId.Value)
                        && s.Status == SessionStatus.Closed && s.PaymentStatus == BillPaymentStatus.Paid && s.Total > 0 && s.ClosedAt < periodStartUtc)
            .Select(s => s.CustomerId!.Value).Distinct().CountAsync(ct);

        var net = bills.Sum(b => b.Total);
        return new SalesKpis(
            NetSales: net,
            GrossSales: bills.Sum(b => b.Subtotal),
            TaxCollected: bills.Sum(b => b.Tax),
            ServiceCharges: bills.Sum(b => b.Service),
            Discounts: bills.Sum(b => b.Discount),
            Bills: bills.Count,
            Orders: orders,
            ItemsSold: itemsSold,
            AverageBill: bills.Count == 0 ? 0 : OrderingService.Money(net / bills.Count),
            UniqueCustomers: customerIds.Count,
            NewCustomers: customerIds.Count - returning,
            ReturningCustomers: returning,
            CancelledOrders: cancelled,
            PendingAmount: pending?.Sum ?? 0,
            PendingBills: pending?.Count ?? 0);
    }
}
