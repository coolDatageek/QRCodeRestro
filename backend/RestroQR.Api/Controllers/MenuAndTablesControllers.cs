using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;
using RestroQR.Api.Services;

namespace RestroQR.Api.Controllers;

[ApiController]
[Route("api/admin/categories")]
[Authorize(Roles = Roles.AllStaff)]
public class CategoriesController(AppDbContext db, Realtime realtime) : ControllerBase
{
    [HttpGet]
    public Task<List<CategoryDto>> List(CancellationToken ct) =>
        db.Categories.AsNoTracking().OrderBy(c => c.SortOrder).ThenBy(c => c.Name)
            .Select(c => new CategoryDto(c.Id, c.Name, c.SortOrder, c.IsActive, c.Items.Count(i => !i.IsDeleted)))
            .ToListAsync(ct);

    [HttpPost]
    [Authorize(Roles = Roles.Management)]
    public async Task<CategoryDto> Create(CategoryUpsertRequest req, CancellationToken ct)
    {
        var c = new Category { Name = req.Name.Trim(), SortOrder = req.SortOrder, IsActive = req.IsActive };
        db.Categories.Add(c);
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        return new CategoryDto(c.Id, c.Name, c.SortOrder, c.IsActive, 0);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public async Task<CategoryDto> Update(int id, CategoryUpsertRequest req, CancellationToken ct)
    {
        var c = await db.Categories.FindAsync([id], ct) ?? throw AppException.NotFound("Category");
        c.Name = req.Name.Trim();
        c.SortOrder = req.SortOrder;
        c.IsActive = req.IsActive;
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        var count = await db.MenuItems.CountAsync(i => i.CategoryId == id && !i.IsDeleted, ct);
        return new CategoryDto(c.Id, c.Name, c.SortOrder, c.IsActive, count);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var c = await db.Categories.FindAsync([id], ct) ?? throw AppException.NotFound("Category");
        if (await db.MenuItems.AnyAsync(i => i.CategoryId == id && !i.IsDeleted, ct))
            throw AppException.BadRequest("Move or delete the items in this category first.");
        if (await db.MenuItems.AnyAsync(i => i.CategoryId == id, ct))
            c.IsActive = false; // keeps history of deleted items intact
        else
            db.Categories.Remove(c);
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        return NoContent();
    }
}

[ApiController]
[Route("api/admin/menu-items")]
[Authorize(Roles = Roles.AllStaff)]
public class MenuItemsController(AppDbContext db, Realtime realtime) : ControllerBase
{
    [HttpGet]
    public async Task<List<MenuItemDto>> List([FromQuery] int? categoryId, CancellationToken ct)
    {
        var q = db.MenuItems.AsNoTracking().Include(m => m.Category).Include(m => m.Variants).Where(m => !m.IsDeleted);
        if (categoryId is not null) q = q.Where(m => m.CategoryId == categoryId);
        var list = await q.OrderBy(m => m.Category!.SortOrder).ThenBy(m => m.SortOrder).ThenBy(m => m.Name).ToListAsync(ct);
        return list.Select(m => m.ToDto()).ToList();
    }

    [HttpPost]
    [Authorize(Roles = Roles.Management)]
    public async Task<MenuItemDto> Create(MenuItemUpsertRequest req, CancellationToken ct)
    {
        var m = new MenuItem();
        await Apply(m, req, ct);
        db.MenuItems.Add(m);
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        return await Get(m.Id, ct);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public async Task<MenuItemDto> Update(int id, MenuItemUpsertRequest req, CancellationToken ct)
    {
        var m = await db.MenuItems.Include(x => x.Variants).FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct)
                ?? throw AppException.NotFound("Menu item");
        await Apply(m, req, ct);
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        return await Get(id, ct);
    }

    /// <summary>Quick "sold out" toggle. Waiters can use it too.</summary>
    [HttpPatch("{id:int}/availability")]
    [Authorize(Roles = Roles.AllStaff)]
    public async Task<MenuItemDto> SetAvailability(int id, AvailabilityRequest req, CancellationToken ct)
    {
        var m = await db.MenuItems.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct) ?? throw AppException.NotFound("Menu item");
        m.IsAvailable = req.IsAvailable;
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        return await Get(id, ct);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var m = await db.MenuItems.FindAsync([id], ct) ?? throw AppException.NotFound("Menu item");
        m.IsDeleted = true; // soft delete: old bills and reports still reference it
        m.IsAvailable = false;
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        return NoContent();
    }

    private async Task<MenuItemDto> Get(int id, CancellationToken ct) =>
        (await db.MenuItems.AsNoTracking().Include(m => m.Category).Include(m => m.Variants).FirstAsync(m => m.Id == id, ct)).ToDto();

    private async Task Apply(MenuItem m, MenuItemUpsertRequest req, CancellationToken ct)
    {
        if (!await db.Categories.AnyAsync(c => c.Id == req.CategoryId, ct)) throw AppException.BadRequest("Category does not exist.");
        m.CategoryId = req.CategoryId;
        m.Name = req.Name.Trim();
        m.Description = string.IsNullOrWhiteSpace(req.Description) ? null : req.Description.Trim();
        m.ImageUrl = string.IsNullOrWhiteSpace(req.ImageUrl) ? null : req.ImageUrl.Trim();
        m.IsVeg = req.IsVeg;
        m.IsAvailable = req.IsAvailable;
        m.IsBestseller = req.IsBestseller;
        m.SortOrder = req.SortOrder;

        var variants = (req.Variants ?? []).Where(v => !string.IsNullOrWhiteSpace(v.Name)).ToList();
        if (variants.Select(v => v.Name.Trim().ToLowerInvariant()).Distinct().Count() != variants.Count)
            throw AppException.BadRequest("Option names must be unique.");
        // Base price = cheapest option when options exist, so the menu shows "from ₹X".
        m.Price = variants.Count > 0 ? variants.Min(v => v.Price) : req.Price;

        db.MenuItemVariants.RemoveRange(m.Variants);
        m.Variants = variants.Select(v => new MenuItemVariant { Name = v.Name.Trim(), Price = v.Price }).ToList();
    }
}

[ApiController]
[Route("api/admin/tables")]
[Authorize(Roles = Roles.AllStaff)]
public class TablesController(AppDbContext db, IOptions<AppOptions> app) : ControllerBase
{
    /// <summary>
    /// Customer-site URL printed in QR codes. When App:PublicBaseUrl is empty (development), use the address
    /// the dashboard was opened from, so opening it via the Mac's Wi-Fi IP gives QR codes a phone can scan.
    /// </summary>
    private string BaseUrl
    {
        get
        {
            if (!string.IsNullOrWhiteSpace(app.Value.PublicBaseUrl)) return app.Value.PublicBaseUrl;
            var host = Request.Headers["X-Forwarded-Host"].FirstOrDefault() ?? Request.Host.Value;
            var scheme = Request.Headers["X-Forwarded-Proto"].FirstOrDefault() ?? Request.Scheme;
            return $"{scheme}://{host}";
        }
    }

    [HttpGet]
    public async Task<List<TableDto>> List(CancellationToken ct) =>
        (await db.Tables.AsNoTracking().OrderBy(t => t.Number).ToListAsync(ct)).Select(t => t.ToDto(BaseUrl)).ToList();

    [HttpPost]
    [Authorize(Roles = Roles.Management)]
    public async Task<TableDto> Create(TableUpsertRequest req, CancellationToken ct)
    {
        if (await db.Tables.AnyAsync(t => t.Number == req.Number, ct)) throw AppException.Conflict($"Table {req.Number} already exists.");
        var t = new DiningTable { Number = req.Number, Label = req.Label, Capacity = req.Capacity, IsActive = req.IsActive, QrToken = QrGenerator.NewToken() };
        db.Tables.Add(t);
        await db.SaveChangesAsync(ct);
        return t.ToDto(BaseUrl);
    }

    /// <summary>Adds N tables after the highest existing table number.</summary>
    [HttpPost("bulk")]
    [Authorize(Roles = Roles.Management)]
    public async Task<List<TableDto>> Bulk(BulkTablesRequest req, CancellationToken ct)
    {
        var start = (await db.Tables.MaxAsync(t => (int?)t.Number, ct) ?? 0) + 1;
        var created = Enumerable.Range(start, req.Count)
            .Select(n => new DiningTable { Number = n, Capacity = req.Capacity, QrToken = QrGenerator.NewToken() }).ToList();
        db.Tables.AddRange(created);
        await db.SaveChangesAsync(ct);
        return created.Select(t => t.ToDto(BaseUrl)).ToList();
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public async Task<TableDto> Update(int id, TableUpsertRequest req, CancellationToken ct)
    {
        var t = await db.Tables.FindAsync([id], ct) ?? throw AppException.NotFound("Table");
        if (await db.Tables.AnyAsync(x => x.Number == req.Number && x.Id != id, ct)) throw AppException.Conflict($"Table {req.Number} already exists.");
        t.Number = req.Number;
        t.Label = req.Label;
        t.Capacity = req.Capacity;
        t.IsActive = req.IsActive;
        await db.SaveChangesAsync(ct);
        return t.ToDto(BaseUrl);
    }

    /// <summary>Generates a new QR link. Old printed QR codes for this table stop working.</summary>
    [HttpPost("{id:int}/regenerate-qr")]
    [Authorize(Roles = Roles.Management)]
    public async Task<TableDto> RegenerateQr(int id, CancellationToken ct)
    {
        var t = await db.Tables.FindAsync([id], ct) ?? throw AppException.NotFound("Table");
        t.QrToken = QrGenerator.NewToken();
        await db.SaveChangesAsync(ct);
        return t.ToDto(BaseUrl);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Management)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var t = await db.Tables.FindAsync([id], ct) ?? throw AppException.NotFound("Table");
        if (await db.Sessions.AnyAsync(s => s.TableId == id && s.Status != SessionStatus.Closed, ct))
            throw AppException.BadRequest("This table has an open bill. Close it first.");
        if (await db.Sessions.AnyAsync(s => s.TableId == id, ct))
            t.IsActive = false; // keep history; just disable the QR
        else
            db.Tables.Remove(t);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    [HttpGet("{id:int}/qr.png")]
    [AllowAnonymous] // image tags can't send auth headers; the token itself is printed on the table anyway
    public async Task<IActionResult> QrPng(int id, [FromQuery] string token, CancellationToken ct)
    {
        var t = await db.Tables.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && x.QrToken == token, ct);
        if (t is null) return NotFound();
        return File(QrGenerator.Png(Mappers.QrUrl(t, BaseUrl)), "image/png", $"table-{t.Number}-qr.png");
    }
}
