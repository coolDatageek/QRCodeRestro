using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;
using RestroQR.Api.Services;

namespace RestroQR.Api.Controllers;

[ApiController]
[Route("api/admin/orders")]
[Authorize(Roles = Roles.AllStaff)]
public class OrdersController(OrderingService ordering) : ControllerBase
{
    /// <summary>active=true: everything not yet served. Otherwise the last N hours.</summary>
    [HttpGet]
    public Task<List<OrderDto>> List([FromQuery] bool active = true, [FromQuery] int hours = 12, CancellationToken ct = default) =>
        ordering.GetOrdersAsync(active, active ? null : DateTime.UtcNow.AddHours(-Math.Clamp(hours, 1, 72)), ct);

    [HttpPatch("{id:int}/status")]
    public Task<OrderDto> UpdateStatus(int id, UpdateOrderStatusRequest req, CancellationToken ct) =>
        ordering.UpdateOrderStatusAsync(id, req.Status, ct);
}

[ApiController]
[Route("api/admin/bills")]
[Authorize(Roles = Roles.FloorStaff)]
public class BillsController(OrderingService ordering, Microsoft.Extensions.Options.IOptions<AppOptions> app) : ControllerBase
{
    /// <summary>Every table with its live status and running bill.</summary>
    [HttpGet("tables")]
    public Task<List<TableStatusDto>> Tables(CancellationToken ct) => ordering.GetTableStatusesAsync(ct);

    [HttpGet("{sessionId:int}")]
    public Task<BillDto> Get(int sessionId, CancellationToken ct) => ordering.GetBillAsync(sessionId, ct);

    [HttpPost("{sessionId:int}/close")]
    public Task<BillDto> Close(int sessionId, CloseBillRequest req, CancellationToken ct) => ordering.CloseBillAsync(sessionId, req, ct);

    /// <summary>The customer-facing link for a bill, to open, copy or send on WhatsApp.</summary>
    [HttpGet("{sessionId:int}/link")]
    public async Task<object> Link(int sessionId, CancellationToken ct)
    {
        var bill = await ordering.GetBillAsync(sessionId, ct);
        return new { url = $"{PublicUrls.BaseUrl(Request, app.Value)}/bill/{bill.ShareToken}" };
    }

    /// <summary>Change a closed bill's payment status: Pending / Paid / Refunded.</summary>
    [HttpPatch("{sessionId:int}/payment")]
    [Authorize(Roles = Roles.FloorStaff)]
    public Task<BillDto> UpdatePayment(int sessionId, UpdatePaymentRequest req, CancellationToken ct) =>
        ordering.UpdatePaymentAsync(sessionId, req, ct);

    /// <summary>Closed bills, newest first, optionally filtered by payment status.</summary>
    [HttpGet("history")]
    public Task<PagedResult<BillListItem>> History([FromQuery] BillPaymentStatus? status, [FromQuery] string? search,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 30, CancellationToken ct = default) =>
        ordering.GetBillHistoryAsync(status, search, page, pageSize, ct);
}

[ApiController]
[Route("api/admin/offers")]
[Authorize(Roles = Roles.AllStaff)]
public class OffersController(OfferService offers) : ControllerBase
{
    [HttpGet]
    public Task<List<OfferDto>> List(CancellationToken ct) => offers.ListAsync(forCustomers: false, ct);

    [HttpPost]
    [Authorize(Roles = Roles.Management)]
    public Task<OfferDto> Create(OfferUpsertRequest req, CancellationToken ct) => offers.SaveAsync(null, req, ct);

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public Task<OfferDto> Update(int id, OfferUpsertRequest req, CancellationToken ct) => offers.SaveAsync(id, req, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await offers.DeleteAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/admin/customers")]
[Authorize(Roles = Roles.Management)]
public class CustomersController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<PagedResult<CustomerListItem>> List(
        [FromQuery] string? search, [FromQuery] string sort = "spent", [FromQuery] int page = 1, [FromQuery] int pageSize = 25,
        CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var q = db.Customers.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            q = q.Where(c => c.Name.ToLower().Contains(s) || c.Phone.Contains(s));
        }
        q = sort switch
        {
            "visits" => q.OrderByDescending(c => c.VisitCount).ThenByDescending(c => c.TotalSpent),
            "recent" => q.OrderByDescending(c => c.LastVisitAt ?? c.CreatedAt),
            "new" => q.OrderByDescending(c => c.CreatedAt),
            "name" => q.OrderBy(c => c.Name),
            _ => q.OrderByDescending(c => c.TotalSpent),
        };
        var total = await q.CountAsync(ct);
        var items = await q.Skip((page - 1) * pageSize).Take(pageSize)
            .Select(c => new CustomerListItem(c.Id, c.Name, c.Phone, c.VisitCount, c.TotalSpent, c.CreatedAt, c.LastVisitAt))
            .ToListAsync(ct);
        return new PagedResult<CustomerListItem>(items, total, page, pageSize);
    }

    [HttpGet("{id:int}")]
    public async Task<CustomerDetail> Get(int id, CancellationToken ct)
    {
        var c = await db.Customers.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Customer");

        var favourites = await db.OrderItems.AsNoTracking()
            .Where(i => db.Orders.Any(o => o.Id == i.OrderId && o.CustomerId == id && o.Status != OrderStatus.Cancelled))
            .GroupBy(i => new { i.MenuItemId, i.ItemName })
            .Select(g => new FavouriteItem(g.Key.MenuItemId, g.Key.ItemName, g.Sum(x => x.Quantity), g.Sum(x => x.LineTotal)))
            .OrderByDescending(f => f.Quantity).Take(10)
            .ToListAsync(ct);

        var visits = await db.Sessions.AsNoTracking().Where(s => s.CustomerId == id)
            .OrderByDescending(s => s.OpenedAt).Take(50)
            .Select(s => new CustomerVisit(s.Id, s.BillNumber, s.Table!.Number, s.OpenedAt, s.ClosedAt, s.Total, s.Status))
            .ToListAsync(ct);

        var item = new CustomerListItem(c.Id, c.Name, c.Phone, c.VisitCount, c.TotalSpent, c.CreatedAt, c.LastVisitAt);
        return new CustomerDetail(item, c.VisitCount == 0 ? 0 : OrderingService.Money(c.TotalSpent / c.VisitCount), favourites, visits);
    }
}

[ApiController]
[Route("api/admin/analytics")]
[Authorize(Roles = Roles.Management)]
public class AnalyticsController(AnalyticsService analytics, AppDbContext db) : ControllerBase
{
    /// <summary>Full sales dashboard for a date range (restaurant local dates, inclusive). Defaults to last 30 days.</summary>
    [HttpGet("sales")]
    public async Task<SalesReport> Sales([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct)
    {
        var settings = await db.GetSettingsAsync(ct);
        var today = TimeHelper.Today(settings.TimeZone);
        var end = to ?? today;
        var start = from ?? end.AddDays(-29);
        if (end.DayNumber - start.DayNumber > 731) throw AppException.BadRequest("Please choose a range of 2 years or less.");
        return await analytics.GetSalesReportAsync(start, end, ct);
    }

    [HttpGet("live")]
    [Authorize(Roles = Roles.FloorStaff)]
    public Task<LiveSnapshot> Live(CancellationToken ct) => analytics.GetLiveSnapshotAsync(ct);
}

[ApiController]
[Route("api/admin/reports")]
[Authorize(Roles = Roles.Management)]
public class ReportsController(ReportService reports, AppDbContext db) : ControllerBase
{
    private async Task<ReportService.Filter> FilterAsync(DateOnly? from, DateOnly? to, string? payment, string? search, int? table, CancellationToken ct)
    {
        var today = TimeHelper.Today((await db.GetSettingsAsync(ct)).TimeZone);
        var end = to ?? today;
        var start = from ?? end.AddDays(-6);
        if (Math.Abs(end.DayNumber - start.DayNumber) > 731) throw AppException.BadRequest("Please choose a range of 2 years or less.");
        return new ReportService.Filter(start, end, payment, search, table);
    }

    /// <summary>Every order in the range with customer, items, amount and payment status.</summary>
    [HttpGet("orders")]
    public async Task<OrderReport> Orders([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? payment,
        [FromQuery] string? search, [FromQuery] int? table, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        await reports.OrdersAsync(await FilterAsync(from, to, payment, search, table, ct), page, pageSize, ct);

    [HttpGet("orders.csv")]
    public async Task<IActionResult> OrdersCsv([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? payment,
        [FromQuery] string? search, [FromQuery] int? table, CancellationToken ct = default)
    {
        var f = await FilterAsync(from, to, payment, search, table, ct);
        return File(await reports.OrdersCsvAsync(f, ct), "text/csv", $"orders-{f.From:yyyy-MM-dd}-to-{f.To:yyyy-MM-dd}.csv");
    }

    /// <summary>Every closed bill in the range with customer, totals, GST and payment.</summary>
    [HttpGet("bills")]
    public async Task<BillReport> Bills([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? payment,
        [FromQuery] string? search, [FromQuery] int? table, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        await reports.BillsAsync(await FilterAsync(from, to, payment, search, table, ct), page, pageSize, ct);

    [HttpGet("bills.csv")]
    public async Task<IActionResult> BillsCsv([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? payment,
        [FromQuery] string? search, [FromQuery] int? table, CancellationToken ct = default)
    {
        var f = await FilterAsync(from, to, payment, search, table, ct);
        return File(await reports.BillsCsvAsync(f, ct), "text/csv", $"bills-{f.From:yyyy-MM-dd}-to-{f.To:yyyy-MM-dd}.csv");
    }
}
