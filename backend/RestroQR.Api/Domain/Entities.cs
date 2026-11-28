namespace RestroQR.Api.Domain;

public enum StaffRole { Owner, Manager, Waiter, Kitchen }

public enum OrderStatus { Pending, Accepted, Preparing, Ready, Served, Cancelled }

public enum SessionStatus { Open, BillRequested, Closed }

/// <summary>How a bill was settled. Recorded manually by staff today; an online gateway can be added later.</summary>
public enum PaymentMethod { Cash, Upi, Card, Online, Other }

public enum PaymentStatus { Pending, Succeeded, Failed, Refunded }

/// <summary>Whether a bill has been paid. Set by the owner/staff.</summary>
public enum BillPaymentStatus { Pending, Paid, Refunded, Cancelled }

public enum OfferKind { Combo, Deal }

public class RestaurantSettings
{
    public int Id { get; set; } = 1;
    public string Name { get; set; } = "My Restaurant";
    public string? Tagline { get; set; }
    public string? Address { get; set; }
    public string? Phone { get; set; }
    public string? LogoUrl { get; set; }
    /// <summary>Banner photo at the top of the customer menu.</summary>
    public string? CoverImageUrl { get; set; }
    public string? GstNumber { get; set; }
    public string CurrencySymbol { get; set; } = "₹";
    public decimal TaxPercent { get; set; } = 5m;
    public decimal ServiceChargePercent { get; set; }
    public string TimeZone { get; set; } = "Asia/Kolkata";
    public bool IsOrderingOpen { get; set; } = true;
    /// <summary>Shown to customers while the kitchen is closed, e.g. "We open at 7 PM".</summary>
    public string? ClosedMessage { get; set; }
    public string? BillFooter { get; set; } = "Thank you! Visit again.";
}

public class StaffUser
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public StaffRole Role { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Category
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
    public List<MenuItem> Items { get; set; } = [];
}

public class MenuItem
{
    public int Id { get; set; }
    public int CategoryId { get; set; }
    public Category? Category { get; set; }
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public decimal Price { get; set; }
    public string? ImageUrl { get; set; }
    public bool IsVeg { get; set; } = true;
    public bool IsAvailable { get; set; } = true;
    public bool IsBestseller { get; set; }
    /// <summary>Soft-delete flag so past orders keep their history.</summary>
    public bool IsDeleted { get; set; }
    public int SortOrder { get; set; }
    public List<MenuItemVariant> Variants { get; set; } = [];
}

public class MenuItemVariant
{
    public int Id { get; set; }
    public int MenuItemId { get; set; }
    public string Name { get; set; } = "";
    public decimal Price { get; set; }
}

public class DiningTable
{
    public int Id { get; set; }
    public int Number { get; set; }
    public string? Label { get; set; }
    public int Capacity { get; set; } = 4;
    /// <summary>Secret, unguessable token printed in the QR code.</summary>
    public string QrToken { get; set; } = "";
    public bool IsActive { get; set; } = true;
}

public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? LastVisitAt { get; set; }
    public int VisitCount { get; set; }
    public decimal TotalSpent { get; set; }
}

/// <summary>One sitting at a table = one bill. Multiple orders can be placed in a session.</summary>
public class TableSession
{
    public int Id { get; set; }
    public int TableId { get; set; }
    public DiningTable? Table { get; set; }
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public SessionStatus Status { get; set; } = SessionStatus.Open;
    public DateTime OpenedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ClosedAt { get; set; }
    public decimal Subtotal { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal ServiceCharge { get; set; }
    public decimal Discount { get; set; }
    public decimal Total { get; set; }
    public PaymentMethod? PaymentMethod { get; set; }
    public BillPaymentStatus PaymentStatus { get; set; } = BillPaymentStatus.Pending;
    public string? BillNumber { get; set; }
    /// <summary>Secret code in the customer's bill link (/bill/{ShareToken}). Unguessable, so only people given the link can open it.</summary>
    public string ShareToken { get; set; } = Services.QrGenerator.NewToken();
    public List<Order> Orders { get; set; } = [];
    public List<Payment> Payments { get; set; } = [];
}

public class Order
{
    public int Id { get; set; }
    public int SessionId { get; set; }
    public TableSession? Session { get; set; }
    public int TableId { get; set; }
    public DiningTable? Table { get; set; }
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public OrderStatus Status { get; set; } = OrderStatus.Pending;
    public decimal Subtotal { get; set; }
    public string? Note { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public List<OrderItem> Items { get; set; } = [];
}

public class OrderItem
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    /// <summary>Set for a normal dish; null when the line is a combo.</summary>
    public int? MenuItemId { get; set; }
    public MenuItem? MenuItem { get; set; }
    /// <summary>Set when the line is a combo offer.</summary>
    public int? OfferId { get; set; }
    /// <summary>Name/price snapshots so menu edits never change past bills.</summary>
    public string ItemName { get; set; } = "";
    public string? VariantName { get; set; }
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
    public decimal LineTotal { get; set; }
    public string? Note { get; set; }
}

/// <summary>
/// Payment records. Today staff record cash/UPI/card manually when closing a bill.
/// Reserved for a future online gateway (e.g. Razorpay): GatewayOrderId / GatewayPaymentId.
/// </summary>
public class Payment
{
    public int Id { get; set; }
    public int SessionId { get; set; }
    public PaymentMethod Method { get; set; }
    public PaymentStatus Status { get; set; } = PaymentStatus.Succeeded;
    public decimal Amount { get; set; }
    public string? Gateway { get; set; }
    public string? GatewayOrderId { get; set; }
    public string? GatewayPaymentId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Combos (a bundle of dishes at one price, orderable) and deals (promotions shown to customers).
/// A future StartsAt makes it "coming soon"; an EndsAt in the past hides it.
/// </summary>
public class Offer
{
    public int Id { get; set; }
    public OfferKind Kind { get; set; }
    public string Title { get; set; } = "";
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    /// <summary>Combo price. Optional for deals.</summary>
    public decimal? Price { get; set; }
    /// <summary>Short label such as "Save 20%" or "Weekend only".</summary>
    public string? Badge { get; set; }
    public DateTime? StartsAt { get; set; }
    public DateTime? EndsAt { get; set; }
    public bool IsActive { get; set; } = true;
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<OfferItem> Items { get; set; } = [];
}

public class OfferItem
{
    public int Id { get; set; }
    public int OfferId { get; set; }
    public int MenuItemId { get; set; }
    public MenuItem? MenuItem { get; set; }
    public int? VariantId { get; set; }
    public int Quantity { get; set; } = 1;
}
