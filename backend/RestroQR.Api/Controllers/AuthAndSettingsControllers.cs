using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;
using RestroQR.Api.Services;

namespace RestroQR.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(AppDbContext db, TokenService tokens) : ControllerBase
{
    [HttpPost("login")]
    [EnableRateLimiting("login")]
    public async Task<ActionResult<LoginResponse>> Login(LoginRequest req, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var user = await db.StaffUsers.FirstOrDefaultAsync(u => u.Email == email, ct);
        if (user is null || !user.IsActive || !BCrypt.Net.BCrypt.Verify(req.Password, user.PasswordHash))
            return Problem(statusCode: 401, title: "Invalid email or password.");
        return new LoginResponse(tokens.CreateStaffToken(user), user.ToDto());
    }

    [HttpGet("me")]
    [Authorize(Roles = Roles.AllStaff)]
    public async Task<StaffDto> Me(CancellationToken ct) =>
        (await db.StaffUsers.FindAsync([User.UserId()], ct) ?? throw AppException.NotFound("User")).ToDto();

    [HttpPost("change-password")]
    [Authorize(Roles = Roles.AllStaff)]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest req, CancellationToken ct)
    {
        var user = await db.StaffUsers.FindAsync([User.UserId()], ct) ?? throw AppException.NotFound("User");
        if (!BCrypt.Net.BCrypt.Verify(req.CurrentPassword, user.PasswordHash))
            throw AppException.BadRequest("Current password is incorrect.");
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/admin/settings")]
[Authorize(Roles = Roles.AllStaff)]
public class SettingsController(AppDbContext db, Realtime realtime) : ControllerBase
{
    [HttpGet]
    public async Task<SettingsDto> Get(CancellationToken ct) => (await db.GetSettingsAsync(ct)).ToDto();

    [HttpPut]
    [Authorize(Roles = Roles.Management)]
    public async Task<SettingsDto> Update(SettingsDto dto, CancellationToken ct)
    {
        try { TimeZoneInfo.FindSystemTimeZoneById(dto.TimeZone); }
        catch { throw AppException.BadRequest("Unknown time zone. Use an IANA id like Asia/Kolkata."); }

        var s = await db.Settings.FirstOrDefaultAsync(ct);
        if (s is null) { s = new RestaurantSettings(); db.Settings.Add(s); }
        s.Name = dto.Name.Trim();
        s.Tagline = dto.Tagline;
        s.Address = dto.Address;
        s.Phone = dto.Phone;
        s.LogoUrl = dto.LogoUrl;
        s.CoverImageUrl = dto.CoverImageUrl;
        s.GstNumber = dto.GstNumber;
        s.CurrencySymbol = dto.CurrencySymbol;
        s.TaxPercent = dto.TaxPercent;
        s.ServiceChargePercent = dto.ServiceChargePercent;
        s.TimeZone = dto.TimeZone;
        // Opening/closing the kitchen is owner-only and has its own endpoint (below); keep the current value here.
        s.BillFooter = dto.BillFooter;
        await db.SaveChangesAsync(ct);
        return s.ToDto();
    }

    /// <summary>Owner-only kitchen switch. Takes effect immediately for every customer.</summary>
    [HttpPut("kitchen")]
    [Authorize(Roles = Roles.Owner)]
    public async Task<SettingsDto> SetKitchen(KitchenStatusRequest req, CancellationToken ct)
    {
        var s = await db.Settings.FirstOrDefaultAsync(ct);
        if (s is null) { s = new RestaurantSettings(); db.Settings.Add(s); }
        s.IsOrderingOpen = req.IsOpen;
        if (req.ClosedMessage is not null) s.ClosedMessage = string.IsNullOrWhiteSpace(req.ClosedMessage) ? null : req.ClosedMessage.Trim();
        await db.SaveChangesAsync(ct);
        await realtime.KitchenChanged(s.IsOrderingOpen, s.IsOrderingOpen ? null : s.ClosedMessage);
        return s.ToDto();
    }
}

[ApiController]
[Route("api/admin/staff")]
[Authorize(Roles = Roles.Owner)]
public class StaffController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<List<StaffDto>> List(CancellationToken ct) =>
        (await db.StaffUsers.AsNoTracking().OrderBy(u => u.Role).ThenBy(u => u.Name).ToListAsync(ct)).Select(u => u.ToDto()).ToList();

    [HttpPost]
    public async Task<StaffDto> Create(StaffUpsertRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Password)) throw AppException.BadRequest("Password is required.");
        var email = req.Email.Trim().ToLowerInvariant();
        if (await db.StaffUsers.AnyAsync(u => u.Email == email, ct)) throw AppException.Conflict("A user with this email already exists.");
        var u = new StaffUser
        {
            Name = req.Name.Trim(), Email = email, Role = req.Role, IsActive = req.IsActive,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password),
        };
        db.StaffUsers.Add(u);
        await db.SaveChangesAsync(ct);
        return u.ToDto();
    }

    [HttpPut("{id:int}")]
    public async Task<StaffDto> Update(int id, StaffUpsertRequest req, CancellationToken ct)
    {
        var u = await db.StaffUsers.FindAsync([id], ct) ?? throw AppException.NotFound("User");
        var email = req.Email.Trim().ToLowerInvariant();
        if (await db.StaffUsers.AnyAsync(x => x.Email == email && x.Id != id, ct)) throw AppException.Conflict("A user with this email already exists.");
        if (id == User.UserId() && (req.Role != StaffRole.Owner || !req.IsActive))
            throw AppException.BadRequest("You cannot demote or deactivate your own account.");
        u.Name = req.Name.Trim();
        u.Email = email;
        u.Role = req.Role;
        u.IsActive = req.IsActive;
        if (!string.IsNullOrWhiteSpace(req.Password)) u.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password);
        await db.SaveChangesAsync(ct);
        return u.ToDto();
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        if (id == User.UserId()) throw AppException.BadRequest("You cannot delete your own account.");
        var u = await db.StaffUsers.FindAsync([id], ct) ?? throw AppException.NotFound("User");
        db.StaffUsers.Remove(u);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/admin/uploads")]
[Authorize(Roles = Roles.Management)]
public class UploadsController(IImageStorage storage) : ControllerBase
{
    [HttpPost("image")]
    [RequestSizeLimit(LocalImageStorage.MaxBytes + 64 * 1024)]
    public async Task<object> Image(IFormFile file, CancellationToken ct) => new { url = await storage.SaveAsync(file, ct) };
}
