using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.IdentityModel.Tokens;
using RestroQR.Api.Domain;

namespace RestroQR.Api.Services;

public class JwtOptions
{
    public string Issuer { get; set; } = "RestroQR";
    public string Audience { get; set; } = "RestroQR";
    public string Key { get; set; } = "";
    public int StaffTokenHours { get; set; } = 12;
    public int CustomerTokenDays { get; set; } = 30;
}

public static class Roles
{
    public const string Customer = "Customer";
    public const string Owner = nameof(StaffRole.Owner);
    public const string Manager = nameof(StaffRole.Manager);
    public const string Waiter = nameof(StaffRole.Waiter);
    public const string Kitchen = nameof(StaffRole.Kitchen);

    public const string Management = Owner + "," + Manager;
    public const string FloorStaff = Owner + "," + Manager + "," + Waiter;
    public const string AllStaff = Owner + "," + Manager + "," + Waiter + "," + Kitchen;
}

public class TokenService(Microsoft.Extensions.Options.IOptions<JwtOptions> options)
{
    private readonly JwtOptions _o = options.Value;

    public string CreateStaffToken(StaffUser u) => Create(
        [
            new Claim(JwtRegisteredClaimNames.Sub, u.Id.ToString()),
            new Claim(ClaimTypes.Name, u.Name),
            new Claim(ClaimTypes.Email, u.Email),
            new Claim(ClaimTypes.Role, u.Role.ToString()),
        ],
        TimeSpan.FromHours(_o.StaffTokenHours));

    public string CreateCustomerToken(Customer c) => Create(
        [
            new Claim(JwtRegisteredClaimNames.Sub, c.Id.ToString()),
            new Claim(ClaimTypes.Name, c.Name),
            new Claim(ClaimTypes.Role, Roles.Customer),
        ],
        TimeSpan.FromDays(_o.CustomerTokenDays));

    private string Create(IEnumerable<Claim> claims, TimeSpan lifetime)
    {
        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_o.Key)), SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(_o.Issuer, _o.Audience, claims, expires: DateTime.UtcNow.Add(lifetime), signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

public static class ClaimsExtensions
{
    public static int UserId(this ClaimsPrincipal p) =>
        int.Parse(p.FindFirstValue(ClaimTypes.NameIdentifier) ?? p.FindFirstValue(JwtRegisteredClaimNames.Sub)
                  ?? throw new UnauthorizedAccessException());
}
