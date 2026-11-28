using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;
using RestroQR.Api.Hubs;

namespace RestroQR.Api.Services;

/// <summary>Thrown for expected business errors; turned into a ProblemDetails response.</summary>
public class AppException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
    public static AppException NotFound(string what) => new(404, $"{what} not found.");
    public static AppException BadRequest(string msg) => new(400, msg);
    public static AppException Conflict(string msg) => new(409, msg);
}

public class AppOptions
{
    /// <summary>Base URL of the customer website, printed in QR codes. e.g. https://order.myrestro.com</summary>
    public string PublicBaseUrl { get; set; } = "http://localhost:5173";
    /// <summary>Shows a public landing page with scannable table QR codes. For demos only, never for a real restaurant.</summary>
    public bool DemoMode { get; set; }
}

public static class Mappers
{
    public static MenuItemDto ToDto(this MenuItem m) => new(
        m.Id, m.CategoryId, m.Category?.Name ?? "", m.Name, m.Description, m.Price, m.ImageUrl,
        m.IsVeg, m.IsAvailable, m.IsBestseller, m.SortOrder,
        m.Variants.OrderBy(v => v.Price).Select(v => new VariantDto(v.Id, v.Name, v.Price)).ToList());

    public static OrderDto ToDto(this Order o) => new(
        o.Id, o.SessionId, o.TableId, o.Table?.Number ?? 0, o.CustomerId, o.Customer?.Name, o.Customer?.Phone,
        o.Status, o.Subtotal, o.Note, o.CreatedAt, o.UpdatedAt,
        o.Items.Select(i => new OrderItemDto(i.Id, i.MenuItemId, i.OfferId, i.ItemName, i.VariantName, i.UnitPrice, i.Quantity, i.LineTotal, i.Note)).ToList());

    public static StaffDto ToDto(this StaffUser u) => new(u.Id, u.Name, u.Email, u.Role, u.IsActive);

    public static SettingsDto ToDto(this RestaurantSettings s) => new(
        s.Name, s.Tagline, s.Address, s.Phone, s.LogoUrl, s.CoverImageUrl, s.GstNumber, s.CurrencySymbol, s.TaxPercent,
        s.ServiceChargePercent, s.TimeZone, s.IsOrderingOpen, s.BillFooter, s.ClosedMessage);

    public static PublicSettingsDto ToPublicDto(this RestaurantSettings s) => new(
        s.Name, s.Tagline, s.LogoUrl, s.CoverImageUrl, s.CurrencySymbol, s.TaxPercent, s.ServiceChargePercent, s.IsOrderingOpen,
        s.IsOrderingOpen ? null : s.ClosedMessage);

    public static TableDto ToDto(this DiningTable t, string baseUrl) => new(
        t.Id, t.Number, t.Label, t.Capacity, t.IsActive, t.QrToken, QrUrl(t, baseUrl));

    public static string QrUrl(DiningTable t, string baseUrl) => $"{baseUrl.TrimEnd('/')}/t/{t.QrToken}";

    public static IQueryable<Order> WithDetails(this IQueryable<Order> q) =>
        q.Include(o => o.Items).Include(o => o.Table).Include(o => o.Customer);
}

public static class SettingsCache
{
    public static async Task<RestaurantSettings> GetSettingsAsync(this AppDbContext db, CancellationToken ct = default) =>
        await db.Settings.AsNoTracking().FirstOrDefaultAsync(ct) ?? new RestaurantSettings();
}

/// <summary>Pushes live events to staff dashboards and customer phones.</summary>
public class Realtime(IHubContext<RestaurantHub> hub)
{
    public const string StaffGroup = "staff";
    public static string TableGroup(int tableId) => $"table-{tableId}";

    public async Task OrderCreated(OrderDto o)
    {
        await hub.Clients.Group(StaffGroup).SendAsync("orderCreated", o);
        await hub.Clients.Group(TableGroup(o.TableId)).SendAsync("orderUpdated", o);
    }

    public async Task OrderUpdated(OrderDto o)
    {
        await hub.Clients.Group(StaffGroup).SendAsync("orderUpdated", o);
        await hub.Clients.Group(TableGroup(o.TableId)).SendAsync("orderUpdated", o);
    }

    public Task TableChanged(int tableId) =>
        Task.WhenAll(
            hub.Clients.Group(StaffGroup).SendAsync("tableChanged", new { tableId }),
            hub.Clients.Group(TableGroup(tableId)).SendAsync("tableChanged", new { tableId }));

    public Task WaiterCalled(int tableId, int tableNumber, string? customerName) =>
        hub.Clients.Group(StaffGroup).SendAsync("waiterCalled", new { tableId, tableNumber, customerName, at = DateTime.UtcNow });

    public Task BillRequested(int tableId, int tableNumber, int sessionId, string? customerName) =>
        hub.Clients.Group(StaffGroup).SendAsync("billRequested", new { tableId, tableNumber, sessionId, customerName, at = DateTime.UtcNow });

    public Task MenuChanged() => hub.Clients.All.SendAsync("menuChanged");

    /// <summary>Kitchen opened/closed: every customer phone and dashboard refreshes immediately.</summary>
    public Task KitchenChanged(bool isOpen, string? message) => hub.Clients.All.SendAsync("kitchenChanged", new { isOpen, message });
}

public static class PublicUrls
{
    /// <summary>
    /// Customer-site URL used in QR codes and bill links. Uses App:PublicBaseUrl when set (production).
    /// In development it uses the address the dashboard was opened from, swapping "localhost" for this
    /// computer's Wi-Fi address so links work on phones on the same network.
    /// </summary>
    public static string BaseUrl(HttpRequest request, AppOptions options)
    {
        if (!string.IsNullOrWhiteSpace(options.PublicBaseUrl)) return options.PublicBaseUrl.TrimEnd('/');
        // Render sets this automatically to the service's public https address.
        if (Environment.GetEnvironmentVariable("RENDER_EXTERNAL_URL") is { Length: > 0 } render) return render.TrimEnd('/');
        var host = request.Headers["X-Forwarded-Host"].FirstOrDefault() ?? request.Host.Value ?? "localhost";
        var scheme = request.Headers["X-Forwarded-Proto"].FirstOrDefault() ?? request.Scheme;
        var uri = new Uri($"{scheme}://{host}");
        if (uri.IsLoopback && LanAddress() is { } lan) return $"{scheme}://{lan}:{uri.Port}";
        return $"{scheme}://{host}";
    }

    private static string? LanAddress() =>
        System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == System.Net.NetworkInformation.OperationalStatus.Up
                        && n.NetworkInterfaceType != System.Net.NetworkInformation.NetworkInterfaceType.Loopback)
            .OrderBy(n => n.Name == "en0" ? 0 : 1) // Wi-Fi on a Mac
            .SelectMany(n => n.GetIPProperties().UnicastAddresses)
            .Select(a => a.Address)
            .FirstOrDefault(a => a.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork
                                 && a.ToString() is var s && (s.StartsWith("192.168.") || s.StartsWith("10.") || s.StartsWith("172.")))
            ?.ToString();
}
