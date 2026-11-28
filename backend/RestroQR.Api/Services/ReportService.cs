using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;

namespace RestroQR.Api.Services;

/// <summary>Detailed sales reports: one row per order or per bill, with customer details. Also exported as CSV for Excel.</summary>
public class ReportService(AppDbContext db)
{
    public record Filter(DateOnly From, DateOnly To, string? PaymentStatus, string? Search, int? Table);

    // ---------------- Orders ----------------

    public async Task<OrderReport> OrdersAsync(Filter f, int page, int pageSize, CancellationToken ct)
    {
        var q = await OrdersQueryAsync(f, ct);
        var all = q.Where(o => o.Status != OrderStatus.Cancelled);
        var summary = new ReportSummary(
            await q.CountAsync(ct),
            await all.CountAsync(ct),
            await all.SelectMany(o => o.Items).SumAsync(i => (int?)i.Quantity, ct) ?? 0,
            await all.SumAsync(o => (decimal?)o.Subtotal, ct) ?? 0,
            await q.CountAsync(o => o.Status == OrderStatus.Cancelled, ct));

        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 200);
        var rows = await ProjectOrders(q.OrderByDescending(o => o.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize)).ToListAsync(ct);
        return new OrderReport(rows.Select(ToRow).ToList(), summary, page, pageSize);
    }

    public async Task<byte[]> OrdersCsvAsync(Filter f, CancellationToken ct)
    {
        var q = await OrdersQueryAsync(f, ct);
        var rows = (await ProjectOrders(q.OrderBy(o => o.CreatedAt)).ToListAsync(ct)).Select(ToRow).ToList();
        var zone = await ZoneAsync(ct);
        var sb = Csv("Date", "Time", "Order #", "Bill no.", "Table", "Customer", "Mobile", "Items", "Qty", "Amount", "Order status", "Payment status", "Paid by");
        foreach (var r in rows)
        {
            var local = TimeZoneInfo.ConvertTimeFromUtc(r.CreatedAt, zone);
            Line(sb, local.ToString("dd-MM-yyyy", CultureInfo.InvariantCulture), local.ToString("HH:mm", CultureInfo.InvariantCulture),
                r.OrderId, r.BillNumber, r.TableNumber, r.CustomerName, r.CustomerPhone, r.Items, r.Quantity, r.Amount,
                r.OrderStatus, r.PaymentStatus, r.PaymentMethod == "Upi" ? "UPI" : r.PaymentMethod);
        }
        return Bytes(sb);
    }

    private async Task<IQueryable<Order>> OrdersQueryAsync(Filter f, CancellationToken ct)
    {
        var (start, end) = await RangeAsync(f, ct);
        var q = db.Orders.AsNoTracking().Where(o => o.CreatedAt >= start && o.CreatedAt < end);
        if (f.Table is not null) q = q.Where(o => o.Table!.Number == f.Table);
        if (!string.IsNullOrWhiteSpace(f.PaymentStatus))
        {
            if (f.PaymentStatus == "Open") q = q.Where(o => o.Session!.Status != SessionStatus.Closed);
            else if (Enum.TryParse<BillPaymentStatus>(f.PaymentStatus, out var ps))
                q = q.Where(o => o.Session!.Status == SessionStatus.Closed && o.Session.PaymentStatus == ps);
        }
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            var s = f.Search.Trim().ToLower();
            var asNumber = int.TryParse(s.TrimStart('#'), out var n) ? n : -1;
            q = q.Where(o => o.Id == asNumber
                             || (o.Customer != null && (o.Customer.Name.ToLower().Contains(s) || o.Customer.Phone.Contains(s)))
                             || (o.Session!.BillNumber != null && o.Session.BillNumber.ToLower().Contains(s)));
        }
        return q;
    }

    private record OrderProjection(int Id, DateTime CreatedAt, int TableNumber, string? CustomerName, string? CustomerPhone,
        string? BillNumber, int SessionId, SessionStatus SessionStatus, BillPaymentStatus PaymentStatus, PaymentMethod? PaymentMethod,
        OrderStatus Status, decimal Subtotal, List<OrderItem> Items);

    private static IQueryable<OrderProjection> ProjectOrders(IQueryable<Order> q) =>
        q.Select(o => new OrderProjection(o.Id, o.CreatedAt, o.Table!.Number,
            o.Customer != null ? o.Customer.Name : null, o.Customer != null ? o.Customer.Phone : null,
            o.Session!.BillNumber, o.SessionId, o.Session.Status, o.Session.PaymentStatus, o.Session.PaymentMethod,
            o.Status, o.Subtotal, o.Items.ToList()));

    private static OrderReportRow ToRow(OrderProjection o) => new(
        o.Id, o.CreatedAt, o.TableNumber, o.CustomerName, o.CustomerPhone, o.BillNumber, o.SessionId,
        string.Join(", ", o.Items.Select(i => $"{i.Quantity}× {i.ItemName}{(i.VariantName is null ? "" : $" ({i.VariantName})")}")),
        o.Items.Sum(i => i.Quantity), o.Subtotal, o.Status.ToString(),
        o.SessionStatus == SessionStatus.Closed ? o.PaymentStatus.ToString() : "Open",
        o.SessionStatus == SessionStatus.Closed ? o.PaymentMethod?.ToString() : null);

    // ---------------- Bills ----------------

    public async Task<BillReport> BillsAsync(Filter f, int page, int pageSize, CancellationToken ct)
    {
        var q = await BillsQueryAsync(f, ct);
        var paid = q.Where(s => s.PaymentStatus == BillPaymentStatus.Paid);
        var summary = new BillReportSummary(
            await q.CountAsync(ct),
            await paid.SumAsync(s => (decimal?)s.Total, ct) ?? 0,
            await q.Where(s => s.PaymentStatus == BillPaymentStatus.Pending).SumAsync(s => (decimal?)s.Total, ct) ?? 0,
            await paid.SumAsync(s => (decimal?)s.TaxAmount, ct) ?? 0,
            await paid.SumAsync(s => (decimal?)s.Discount, ct) ?? 0,
            await q.CountAsync(s => s.PaymentStatus == BillPaymentStatus.Cancelled, ct));

        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 200);
        var rows = await ProjectBills(q.OrderByDescending(s => s.ClosedAt).Skip((page - 1) * pageSize).Take(pageSize)).ToListAsync(ct);
        return new BillReport(rows, summary, page, pageSize);
    }

    public async Task<byte[]> BillsCsvAsync(Filter f, CancellationToken ct)
    {
        var q = await BillsQueryAsync(f, ct);
        var rows = await ProjectBills(q.OrderBy(s => s.ClosedAt)).ToListAsync(ct);
        var zone = await ZoneAsync(ct);
        var sb = Csv("Date", "Time", "Bill no.", "Table", "Customer", "Mobile", "Orders", "Items", "Subtotal", "GST", "Service charge", "Discount", "Total", "Payment status", "Paid by");
        foreach (var r in rows)
        {
            var local = TimeZoneInfo.ConvertTimeFromUtc(r.ClosedAt ?? r.OpenedAt, zone);
            Line(sb, local.ToString("dd-MM-yyyy", CultureInfo.InvariantCulture), local.ToString("HH:mm", CultureInfo.InvariantCulture),
                r.BillNumber, r.TableNumber, r.CustomerName, r.CustomerPhone, r.OrderCount, r.ItemCount, r.Subtotal, r.Tax, r.ServiceCharge,
                r.Discount, r.Total, r.PaymentStatus, r.PaymentMethod == "Upi" ? "UPI" : r.PaymentMethod);
        }
        return Bytes(sb);
    }

    private async Task<IQueryable<TableSession>> BillsQueryAsync(Filter f, CancellationToken ct)
    {
        var (start, end) = await RangeAsync(f, ct);
        var q = db.Sessions.AsNoTracking().Where(s => s.Status == SessionStatus.Closed && s.ClosedAt >= start && s.ClosedAt < end && s.Orders.Any());
        if (f.Table is not null) q = q.Where(s => s.Table!.Number == f.Table);
        if (!string.IsNullOrWhiteSpace(f.PaymentStatus) && Enum.TryParse<BillPaymentStatus>(f.PaymentStatus, out var ps))
            q = q.Where(s => s.PaymentStatus == ps);
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            var s = f.Search.Trim().ToLower();
            q = q.Where(x => (x.BillNumber != null && x.BillNumber.ToLower().Contains(s))
                             || (x.Customer != null && (x.Customer.Name.ToLower().Contains(s) || x.Customer.Phone.Contains(s))));
        }
        return q;
    }

    private static IQueryable<BillReportRow> ProjectBills(IQueryable<TableSession> q) =>
        q.Select(s => new BillReportRow(s.Id, s.BillNumber, s.OpenedAt, s.ClosedAt, s.Table!.Number,
            s.Customer != null ? s.Customer.Name : null, s.Customer != null ? s.Customer.Phone : null,
            s.Orders.Count(o => o.Status != OrderStatus.Cancelled),
            s.Orders.Where(o => o.Status != OrderStatus.Cancelled).SelectMany(o => o.Items).Sum(i => (int?)i.Quantity) ?? 0,
            s.Subtotal, s.TaxAmount, s.ServiceCharge, s.Discount, s.Total, s.PaymentStatus.ToString(),
            s.PaymentMethod != null ? s.PaymentMethod.ToString() : null));

    // ---------------- helpers ----------------

    private async Task<(DateTime start, DateTime end)> RangeAsync(Filter f, CancellationToken ct)
    {
        var tz = (await db.GetSettingsAsync(ct)).TimeZone;
        var (from, to) = f.To < f.From ? (f.To, f.From) : (f.From, f.To);
        return (TimeHelper.LocalDateStartUtc(from, tz), TimeHelper.LocalDateStartUtc(to.AddDays(1), tz));
    }

    private async Task<TimeZoneInfo> ZoneAsync(CancellationToken ct) => TimeHelper.Zone((await db.GetSettingsAsync(ct)).TimeZone);

    private static StringBuilder Csv(params string[] headers)
    {
        var sb = new StringBuilder();
        Line(sb, headers);
        return sb;
    }

    private static void Line(StringBuilder sb, params object?[] values) =>
        sb.AppendLine(string.Join(",", values.Select(v =>
        {
            var s = v switch
            {
                null => "",
                decimal d => d.ToString("0.00", CultureInfo.InvariantCulture),
                _ => Convert.ToString(v, CultureInfo.InvariantCulture) ?? "",
            };
            // Stop spreadsheet formula injection, then quote.
            if (s.Length > 0 && "=+-@".Contains(s[0]) && v is string) s = "'" + s;
            return $"\"{s.Replace("\"", "\"\"")}\"";
        })));

    /// <summary>UTF-8 with BOM so Excel shows ₹ and names correctly.</summary>
    private static byte[] Bytes(StringBuilder sb) => [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(sb.ToString())];
}
