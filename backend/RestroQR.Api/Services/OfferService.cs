using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;

namespace RestroQR.Api.Services;

/// <summary>Combos (orderable bundles at one price) and deals (promotions). Managed by the owner, shown on the customer menu.</summary>
public class OfferService(AppDbContext db, Realtime realtime)
{
    public async Task<List<OfferDto>> ListAsync(bool forCustomers, CancellationToken ct)
    {
        var offers = await db.Offers.AsNoTracking().Include(o => o.Items).ThenInclude(i => i.MenuItem).ThenInclude(m => m!.Variants)
            .OrderBy(o => o.SortOrder).ThenByDescending(o => o.CreatedAt).AsSplitQuery().ToListAsync(ct);
        var now = DateTime.UtcNow;
        var list = offers.Select(o => ToDto(o, now)).ToList();
        // Customers see what's live now and what's coming soon; never hidden or ended ones.
        return forCustomers ? list.Where(o => o.State is "Live" or "Upcoming").ToList() : list;
    }

    public async Task<OfferDto> GetAsync(int id, CancellationToken ct)
    {
        var o = await db.Offers.AsNoTracking().Include(x => x.Items).ThenInclude(i => i.MenuItem).ThenInclude(m => m!.Variants)
                    .AsSplitQuery().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Offer");
        return ToDto(o, DateTime.UtcNow);
    }

    public async Task<OfferDto> SaveAsync(int? id, OfferUpsertRequest req, CancellationToken ct)
    {
        var o = id is null ? new Offer() : await db.Offers.Include(x => x.Items).FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Offer");

        var items = (req.Items ?? []).ToList();
        if (req.Kind == OfferKind.Combo)
        {
            if (items.Count == 0) throw AppException.BadRequest("Add at least one dish to the combo.");
            if (req.Price is null or <= 0) throw AppException.BadRequest("Enter the combo price.");
        }
        if (req.StartsAt is not null && req.EndsAt is not null && req.EndsAt <= req.StartsAt)
            throw AppException.BadRequest("End date must be after the start date.");

        var ids = items.Select(i => i.MenuItemId).Distinct().ToList();
        var dishes = await db.MenuItems.Include(m => m.Variants).Where(m => ids.Contains(m.Id) && !m.IsDeleted).ToDictionaryAsync(m => m.Id, ct);
        foreach (var i in items)
        {
            if (!dishes.TryGetValue(i.MenuItemId, out var dish)) throw AppException.BadRequest("A dish in this offer no longer exists.");
            if (dish.Variants.Count > 0 && dish.Variants.All(v => v.Id != i.VariantId))
                throw AppException.BadRequest($"Choose an option (e.g. Half/Full) for \"{dish.Name}\".");
        }

        o.Kind = req.Kind;
        o.Title = req.Title.Trim();
        o.Description = string.IsNullOrWhiteSpace(req.Description) ? null : req.Description.Trim();
        o.ImageUrl = string.IsNullOrWhiteSpace(req.ImageUrl) ? null : req.ImageUrl.Trim();
        o.Price = req.Price;
        o.Badge = string.IsNullOrWhiteSpace(req.Badge) ? null : req.Badge.Trim();
        o.StartsAt = req.StartsAt?.ToUniversalTime();
        o.EndsAt = req.EndsAt?.ToUniversalTime();
        o.IsActive = req.IsActive;
        o.SortOrder = req.SortOrder;
        db.OfferItems.RemoveRange(o.Items);
        o.Items = items.Select(i => new OfferItem
        {
            MenuItemId = i.MenuItemId,
            VariantId = dishes[i.MenuItemId].Variants.Count > 0 ? i.VariantId : null,
            Quantity = i.Quantity,
        }).ToList();

        if (id is null) db.Offers.Add(o);
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
        return await GetAsync(o.Id, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        var o = await db.Offers.FindAsync([id], ct) ?? throw AppException.NotFound("Offer");
        db.Offers.Remove(o); // past orders keep the combo name and price on their lines
        await db.SaveChangesAsync(ct);
        await realtime.MenuChanged();
    }

    public static OfferDto ToDto(Offer o, DateTime nowUtc)
    {
        var items = o.Items.Where(i => i.MenuItem is { IsDeleted: false }).Select(i =>
        {
            var m = i.MenuItem!;
            var v = m.Variants.FirstOrDefault(x => x.Id == i.VariantId);
            return new OfferItemDto(m.Id, v?.Id, m.Name, v?.Name, i.Quantity, v?.Price ?? m.Price, m.IsAvailable, m.IsVeg);
        }).ToList();

        var state = !o.IsActive ? "Hidden"
            : o.EndsAt is not null && o.EndsAt <= nowUtc ? "Ended"
            : o.StartsAt is not null && o.StartsAt > nowUtc ? "Upcoming"
            : "Live";
        var orderable = o.Kind == OfferKind.Combo && state == "Live" && o.Price > 0
                        && items.Count > 0 && items.Count == o.Items.Count && items.All(i => i.IsAvailable);

        return new OfferDto(o.Id, o.Kind, o.Title, o.Description, o.ImageUrl, o.Price,
            items.Sum(i => i.UnitPrice * i.Quantity), o.Badge, o.StartsAt, o.EndsAt, o.IsActive, o.SortOrder,
            state, orderable, items.Count > 0 && items.All(i => i.IsVeg), items);
    }
}
