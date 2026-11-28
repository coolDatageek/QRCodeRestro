using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using RestroQR.Api.Data;
using RestroQR.Api.Hubs;
using RestroQR.Api.Services;
using RestroQR.Api.Services.Payments;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// ---------- Options ----------
builder.Services.Configure<JwtOptions>(config.GetSection("Jwt"));
builder.Services.Configure<AppOptions>(config.GetSection("App"));
builder.Services.Configure<SeedOptions>(config.GetSection("Seed"));
builder.Services.Configure<PaymentOptions>(config.GetSection("Payments")); // reserved for future online payments

var jwt = config.GetSection("Jwt").Get<JwtOptions>() ?? new();
if (Encoding.UTF8.GetByteCount(jwt.Key) < 32)
    throw new InvalidOperationException("Jwt:Key must be at least 32 characters. Set it via user-secrets or the Jwt__Key environment variable.");

// ---------- Database ----------
var connectionString = DbConnection.Normalize(
    config.GetConnectionString("Default") is { Length: > 0 } cs ? cs : config["DATABASE_URL"]
    ?? throw new InvalidOperationException("Set ConnectionStrings__Default (or DATABASE_URL) to your PostgreSQL connection string."));
builder.Services.AddDbContext<AppDbContext>(o => o.UseNpgsql(connectionString));

// ---------- Auth ----------
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = true;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = jwt.Issuer,
        ValidateAudience = true, ValidAudience = jwt.Audience,
        ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
        ClockSkew = TimeSpan.FromMinutes(1),
    };
    // SignalR sends the token in the query string for WebSockets.
    o.Events = new JwtBearerEvents
    {
        OnMessageReceived = ctx =>
        {
            var token = ctx.Request.Query["access_token"];
            if (!string.IsNullOrEmpty(token) && ctx.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                ctx.Token = token;
            return Task.CompletedTask;
        },
    };
});
builder.Services.AddAuthorization();

// ---------- Rate limiting (protects public QR endpoints from abuse) ----------
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    static string Ip(HttpContext c) => c.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    o.AddPolicy("public", c => RateLimitPartition.GetFixedWindowLimiter(Ip(c), _ => new() { PermitLimit = 120, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("orders", c => RateLimitPartition.GetFixedWindowLimiter(Ip(c), _ => new() { PermitLimit = 15, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("login", c => RateLimitPartition.GetFixedWindowLimiter(Ip(c), _ => new() { PermitLimit = 10, Window = TimeSpan.FromMinutes(5) }));
});

// ---------- App services ----------
builder.Services.AddScoped<TokenService>();
builder.Services.AddScoped<OrderingService>();
builder.Services.AddScoped<AnalyticsService>();
builder.Services.AddScoped<OfferService>();
builder.Services.AddScoped<ReportService>();
builder.Services.AddSingleton<Realtime>();
builder.Services.AddSingleton<IImageStorage, LocalImageStorage>();

builder.Services.AddControllers().AddJsonOptions(o =>
    o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddSignalR().AddJsonProtocol(o =>
    o.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();

var allowedOrigins = config.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();
InvoicePdf.Initialize(app.Environment.ContentRootPath);

// ---------- Errors -> ProblemDetails ----------
app.UseExceptionHandler(e => e.Run(async ctx =>
{
    var ex = ctx.Features.Get<IExceptionHandlerFeature>()?.Error;
    var (status, title) = ex switch
    {
        AppException a => (a.StatusCode, a.Message),
        UnauthorizedAccessException => (401, "Unauthorized"),
        _ => (500, "Something went wrong. Please try again."),
    };
    if (status == 500) app.Logger.LogError(ex, "Unhandled error");
    ctx.Response.StatusCode = status;
    await Results.Problem(statusCode: status, title: title).ExecuteAsync(ctx);
}));

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference(); // API explorer at /scalar
}

app.UseDefaultFiles();
app.UseStaticFiles();
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<RestaurantHub>("/hubs/restaurant");
app.MapGet("/api/health", () => Results.Ok(new { status = "ok" }));

// In production the built React app is copied into wwwroot; send unknown routes to it.
app.MapFallbackToFile("index.html");

// ---------- Migrate + seed ----------
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
    var seed = scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Options.IOptions<SeedOptions>>().Value;
    await Seeder.RunAsync(db, seed, app.Logger);
}

app.Run();

/// <summary>Accepts both Npgsql "Host=...;" strings and postgres:// URLs (as given by Neon, Render, Supabase).</summary>
static class DbConnection
{
    public static string Normalize(string value)
    {
        if (!value.StartsWith("postgres://") && !value.StartsWith("postgresql://")) return value;
        var uri = new Uri(value);
        var userInfo = Uri.UnescapeDataString(uri.UserInfo).Split(':', 2);
        var query = System.Web.HttpUtility.ParseQueryString(uri.Query);
        var b = new Npgsql.NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.Port > 0 ? uri.Port : 5432,
            Database = uri.AbsolutePath.Trim('/'),
            Username = userInfo[0],
            Password = userInfo.Length > 1 ? userInfo[1] : null,
            // Use SSL when the URL asks for it (Neon: sslmode=require); otherwise use it if the server offers it (Render internal URLs).
            SslMode = query["sslmode"]?.ToLowerInvariant() switch
            {
                "disable" => Npgsql.SslMode.Disable,
                "require" or "verify-ca" or "verify-full" => Npgsql.SslMode.Require,
                _ => Npgsql.SslMode.Prefer,
            },
        };
        return b.ConnectionString;
    }
}
