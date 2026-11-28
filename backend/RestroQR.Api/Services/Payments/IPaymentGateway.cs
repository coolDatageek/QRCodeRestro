using RestroQR.Api.Domain;

namespace RestroQR.Api.Services.Payments;

// ─────────────────────────────────────────────────────────────────────────────
// FUTURE: online payments (Razorpay / UPI).
//
// Nothing here is registered or exposed yet. Bills are settled at the counter and
// staff record the method (Cash / UPI / Card) when closing the bill.
//
// To add Razorpay later:
//   1. Implement IPaymentGateway in RazorpayPaymentGateway (Razorpay .NET SDK).
//   2. Register it in Program.cs when Payments:Enabled = true.
//   3. Add endpoints: POST /api/public/payments/create  -> CreateOrderAsync
//                     POST /api/public/payments/verify  -> VerifyAsync, then close the bill
//                     POST /api/webhooks/razorpay       -> VerifyWebhook
//   4. Store results in the existing Payment table (Gateway, GatewayOrderId, GatewayPaymentId).
// ─────────────────────────────────────────────────────────────────────────────

public class PaymentOptions
{
    public bool Enabled { get; set; }
    public string Provider { get; set; } = "Razorpay";
    public string? KeyId { get; set; }
    public string? KeySecret { get; set; }
    public string? WebhookSecret { get; set; }
}

public record GatewayOrder(string GatewayOrderId, decimal Amount, string Currency, string PublicKey);

public interface IPaymentGateway
{
    string Name { get; }
    Task<GatewayOrder> CreateOrderAsync(TableSession session, decimal amount, CancellationToken ct);
    Task<bool> VerifyAsync(string gatewayOrderId, string gatewayPaymentId, string signature, CancellationToken ct);
    bool VerifyWebhook(string body, string signature);
    Task RefundAsync(Payment payment, decimal amount, CancellationToken ct);
}
