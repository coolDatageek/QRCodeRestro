using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Dtos;
using RestroQR.Api.Services;

namespace RestroQR.Api.Controllers;

/// <summary>Endpoints used by customers who scanned a table QR code.</summary>
[ApiController]
[Route("api/public")]
[EnableRateLimiting("public")]
public class PublicController(AppDbContext db, OrderingService ordering, TokenService tokens, OfferService offers,
    Microsoft.Extensions.Options.IOptions<AppOptions> app) : ControllerBase
{
    [HttpGet("tables/{token}/menu")]
    public async Task<PublicMenuResponse> Menu(string token, CancellationToken ct)
    {
        var table = await db.Tables.AsNoTracking().FirstOrDefaultAsync(t => t.QrToken == token && t.IsActive, ct)
                    ?? throw AppException.NotFound("Table");
        var settings = await db.GetSettingsAsync(ct);
        var cats = await db.Categories.AsNoTracking()
            .Where(c => c.IsActive)
            .Include(c => c.Items.Where(i => !i.IsDeleted).OrderBy(i => i.SortOrder).ThenBy(i => i.Name))
            .ThenInclude(i => i.Variants)
            .OrderBy(c => c.SortOrder).ThenBy(c => c.Name)
            .AsSplitQuery()
            .ToListAsync(ct);

        var categories = cats
            .Where(c => c.Items.Count > 0)
            .Select(c => new PublicMenuCategory(c.Id, c.Name, c.Items.Select(i => { i.Category = c; return i.ToDto(); }).ToList()))
            .ToList();

        return new PublicMenuResponse(new PublicTableDto(table.Id, table.Number, table.Label), settings.ToPublicDto(), categories,
            await offers.ListAsync(forCustomers: true, ct));
    }

    /// <summary>Demo landing page data: restaurant name and a few table QR codes. 404 unless App:DemoMode is on.</summary>
    [HttpGet("demo")]
    public async Task<IActionResult> Demo(CancellationToken ct)
    {
        if (!app.Value.DemoMode) return NotFound();
        var settings = await db.GetSettingsAsync(ct);
        var baseUrl = PublicUrls.BaseUrl(Request, app.Value);
        var tables = await db.Tables.AsNoTracking().Where(t => t.IsActive).OrderBy(t => t.Number).Take(3).ToListAsync(ct);
        return Ok(new
        {
            restaurant = settings.Name,
            tagline = settings.Tagline,
            coverImageUrl = settings.CoverImageUrl,
            tables = tables.Select(t => new { t.Id, t.Number, t.QrToken, qrUrl = Mappers.QrUrl(t, baseUrl) }),
        });
    }

    /// <summary>Customer enters name + mobile. Returns a token used for placing orders.</summary>
    [HttpPost("customers/identify")]
    public async Task<CustomerSessionResponse> Identify(IdentifyRequest req, CancellationToken ct)
    {
        var phone = req.Phone.Trim();
        var name = req.Name.Trim();
        var c = await db.Customers.FirstOrDefaultAsync(x => x.Phone == phone, ct);
        if (c is null)
        {
            c = new Domain.Customer { Name = name, Phone = phone };
            db.Customers.Add(c);
        }
        else c.Name = name;
        await db.SaveChangesAsync(ct);
        return new CustomerSessionResponse(tokens.CreateCustomerToken(c), c.Id, c.Name, c.Phone);
    }

    [HttpPost("orders")]
    [Authorize(Roles = Roles.Customer)]
    [EnableRateLimiting("orders")]
    public Task<OrderDto> PlaceOrder(PlaceOrderRequest req, CancellationToken ct) =>
        ordering.PlaceOrderAsync(User.UserId(), req, ct);

    /// <summary>Running bill + all orders for the current sitting at this table.</summary>
    [HttpGet("tables/{token}/bill")]
    public async Task<ActionResult<BillDto>> CurrentBill(string token, CancellationToken ct)
    {
        var bill = await ordering.GetCurrentTableBillAsync(token, ct);
        return bill is null ? NoContent() : bill;
    }

    /// <summary>The printable invoice behind a bill link. Anyone with the link can open it (the code is unguessable).</summary>
    [HttpGet("bills/{shareToken}")]
    public Task<InvoiceDto> Invoice(string shareToken, CancellationToken ct) => ordering.GetInvoiceAsync(shareToken, ct);

    /// <summary>The bill as a PDF file (same secret link code as the invoice page).</summary>
    [HttpGet("bills/{shareToken}/pdf")]
    public async Task<IActionResult> InvoicePdfFile(string shareToken, [FromQuery] bool download = false, CancellationToken ct = default)
    {
        var inv = await ordering.GetInvoiceAsync(shareToken, ct);
        var pdf = Services.InvoicePdf.Generate(inv);
        var name = $"{(inv.BillNumber ?? "running-bill")}-{inv.Restaurant.Name}".Replace(' ', '-') + ".pdf";
        // inline = opens in the browser's PDF viewer; download=true saves the file.
        return download ? File(pdf, "application/pdf", name) : File(pdf, "application/pdf");
    }

    /// <summary>The signed-in customer's bills across all visits.</summary>
    [HttpGet("my-bills")]
    [Authorize(Roles = Roles.Customer)]
    public Task<List<MyBillItem>> MyBills(CancellationToken ct) => ordering.GetCustomerBillsAsync(User.UserId(), ct);

    [HttpPost("bill-request")]
    [Authorize(Roles = Roles.Customer)]
    public async Task<IActionResult> RequestBill(TableTokenRequest req, CancellationToken ct)
    {
        await ordering.RequestBillAsync(req.TableToken, ct);
        return NoContent();
    }

    [HttpPost("call-waiter")]
    [EnableRateLimiting("orders")]
    public async Task<IActionResult> CallWaiter(TableTokenRequest req, CancellationToken ct)
    {
        await ordering.CallWaiterAsync(req.TableToken, User.IsInRole(Roles.Customer) ? User.FindFirstValue(ClaimTypes.Name) : null, ct);
        return NoContent();
    }
}
