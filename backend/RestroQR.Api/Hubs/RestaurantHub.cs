using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Data;
using RestroQR.Api.Services;

namespace RestroQR.Api.Hubs;

/// <summary>
/// Single real-time hub. Staff (JWT with a staff role) are auto-joined to the "staff" group.
/// Customers call JoinTable with their table's QR token to receive status updates for that table.
/// </summary>
public class RestaurantHub(AppDbContext db) : Hub
{
    public override async Task OnConnectedAsync()
    {
        var role = Context.User?.FindFirstValue(ClaimTypes.Role);
        if (role is not null && role != Roles.Customer)
            await Groups.AddToGroupAsync(Context.ConnectionId, Realtime.StaffGroup);
        await base.OnConnectedAsync();
    }

    public async Task<bool> JoinTable(string tableToken)
    {
        var tableId = await db.Tables.Where(t => t.QrToken == tableToken && t.IsActive)
            .Select(t => (int?)t.Id).FirstOrDefaultAsync();
        if (tableId is null) return false;
        await Groups.AddToGroupAsync(Context.ConnectionId, Realtime.TableGroup(tableId.Value));
        return true;
    }
}
