using System.ComponentModel.DataAnnotations;
using RestroQR.Api.Domain;

namespace RestroQR.Api.Dtos;

// ---------- Auth ----------
public record LoginRequest([Required, EmailAddress] string Email, [Required] string Password);
public record StaffDto(int Id, string Name, string Email, StaffRole Role, bool IsActive);
public record LoginResponse(string Token, StaffDto User);

public record StaffUpsertRequest(
    [Required, MaxLength(120)] string Name,
    [Required, EmailAddress, MaxLength(200)] string Email,
    [MinLength(6)] string? Password,
    StaffRole Role,
    bool IsActive = true);

public record ChangePasswordRequest([Required] string CurrentPassword, [Required, MinLength(6)] string NewPassword);

// ---------- Settings ----------
public record SettingsDto(
    [Required, MaxLength(120)] string Name,
    string? Tagline,
    string? Address,
    string? Phone,
    string? LogoUrl,
    string? CoverImageUrl,
    string? GstNumber,
    [Required, MaxLength(5)] string CurrencySymbol,
    [Range(0, 50)] decimal TaxPercent,
    [Range(0, 30)] decimal ServiceChargePercent,
    [Required] string TimeZone,
    bool IsOrderingOpen,
    string? BillFooter,
    string? ClosedMessage = null);

/// <summary>Owner's kitchen open/closed switch.</summary>
public record KitchenStatusRequest(bool IsOpen, [MaxLength(200)] string? ClosedMessage);

// ---------- Menu ----------
public record CategoryDto(int Id, string Name, int SortOrder, bool IsActive, int ItemCount);
public record CategoryUpsertRequest([Required, MaxLength(80)] string Name, int SortOrder, bool IsActive = true);

public record VariantDto(int Id, string Name, decimal Price);
public record VariantInput([Required, MaxLength(60)] string Name, [Range(0, 1_000_000)] decimal Price);

public record MenuItemDto(
    int Id, int CategoryId, string CategoryName, string Name, string? Description, decimal Price,
    string? ImageUrl, bool IsVeg, bool IsAvailable, bool IsBestseller, int SortOrder, List<VariantDto> Variants);

public record MenuItemUpsertRequest(
    [Range(1, int.MaxValue)] int CategoryId,
    [Required, MaxLength(120)] string Name,
    [MaxLength(500)] string? Description,
    [Range(0, 1_000_000)] decimal Price,
    string? ImageUrl,
    bool IsVeg,
    bool IsAvailable,
    bool IsBestseller,
    int SortOrder,
    List<VariantInput>? Variants);

public record AvailabilityRequest(bool IsAvailable);

// ---------- Tables ----------
public record TableDto(int Id, int Number, string? Label, int Capacity, bool IsActive, string QrToken, string QrUrl);
public record TableUpsertRequest([Range(1, 10_000)] int Number, [MaxLength(60)] string? Label, [Range(1, 50)] int Capacity, bool IsActive = true);
public record BulkTablesRequest([Range(1, 200)] int Count, [Range(1, 50)] int Capacity = 4);

// ---------- Public (customer) ----------
public record PublicTableDto(int TableId, int Number, string? Label);
public record PublicMenuCategory(int Id, string Name, List<MenuItemDto> Items);
public record PublicMenuResponse(PublicTableDto Table, PublicSettingsDto Restaurant, List<PublicMenuCategory> Categories, List<OfferDto> Offers);
public record PublicSettingsDto(string Name, string? Tagline, string? LogoUrl, string? CoverImageUrl, string CurrencySymbol, decimal TaxPercent, decimal ServiceChargePercent, bool IsOrderingOpen, string? ClosedMessage);

public record IdentifyRequest(
    [Required, MaxLength(120), MinLength(2)] string Name,
    [Required, RegularExpression(@"^[6-9]\d{9}$", ErrorMessage = "Enter a valid 10-digit mobile number")] string Phone);
public record CustomerSessionResponse(string Token, int CustomerId, string Name, string Phone);

/// <summary>A dish (MenuItemId [+ VariantId]) or a combo (OfferId).</summary>
public record CartLine(int? MenuItemId, int? VariantId, int? OfferId, [Range(1, 50)] int Quantity, [MaxLength(200)] string? Note);
public record PlaceOrderRequest([Required] string TableToken, [Required, MinLength(1)] List<CartLine> Items, [MaxLength(300)] string? Note);
public record TableTokenRequest([Required] string TableToken);

// ---------- Orders / bills ----------
public record OrderItemDto(int Id, int? MenuItemId, int? OfferId, string ItemName, string? VariantName, decimal UnitPrice, int Quantity, decimal LineTotal, string? Note);

public record OrderDto(
    int Id, int SessionId, int TableId, int TableNumber, int? CustomerId, string? CustomerName, string? CustomerPhone,
    OrderStatus Status, decimal Subtotal, string? Note, DateTime CreatedAt, DateTime UpdatedAt, List<OrderItemDto> Items);

public record UpdateOrderStatusRequest(OrderStatus Status);

public record BillDto(
    int SessionId, int TableId, int TableNumber, SessionStatus Status, int? CustomerId, string? CustomerName, string? CustomerPhone,
    DateTime OpenedAt, DateTime? ClosedAt, string? BillNumber,
    decimal Subtotal, decimal TaxPercent, decimal TaxAmount, decimal ServiceChargePercent, decimal ServiceCharge,
    decimal Discount, decimal Total, PaymentMethod? PaymentMethod, BillPaymentStatus PaymentStatus, List<OrderDto> Orders,
    string ShareToken);

/// <summary>Close the table's bill. Pending = customer pays later; Cancelled = void the bill (not counted in sales). Both free the table.</summary>
public record CloseBillRequest(PaymentMethod? PaymentMethod, [Range(0, 1_000_000)] decimal Discount = 0, BillPaymentStatus PaymentStatus = BillPaymentStatus.Paid);
public record UpdatePaymentRequest(BillPaymentStatus Status, PaymentMethod? Method);
public record BillListItem(int SessionId, string? BillNumber, int TableNumber, string? CustomerName, string? CustomerPhone,
    DateTime OpenedAt, DateTime? ClosedAt, decimal Total, PaymentMethod? PaymentMethod, BillPaymentStatus PaymentStatus);

public record TableStatusDto(int TableId, int Number, string? Label, int Capacity, bool IsActive,
    int? SessionId, SessionStatus? SessionStatus, string? CustomerName, decimal RunningTotal, int ActiveOrders, DateTime? OpenedAt);

// ---------- Customers ----------
public record CustomerListItem(int Id, string Name, string Phone, int VisitCount, decimal TotalSpent, DateTime CreatedAt, DateTime? LastVisitAt);
public record FavouriteItem(int? MenuItemId, string Name, int Quantity, decimal Revenue);
public record CustomerVisit(int SessionId, string? BillNumber, int TableNumber, DateTime OpenedAt, DateTime? ClosedAt, decimal Total, SessionStatus Status);
public record CustomerDetail(CustomerListItem Customer, decimal AverageBill, List<FavouriteItem> Favourites, List<CustomerVisit> Visits);
public record PagedResult<T>(List<T> Items, int Total, int Page, int PageSize);

// ---------- Analytics ----------
public record SalesKpis(
    decimal NetSales, decimal GrossSales, decimal TaxCollected, decimal ServiceCharges, decimal Discounts,
    int Bills, int Orders, int ItemsSold, decimal AverageBill, int UniqueCustomers, int NewCustomers, int ReturningCustomers,
    int CancelledOrders, decimal PendingAmount, int PendingBills);

public record TimePoint(string Label, decimal Revenue, int Bills);
public record HourPoint(int Hour, decimal Revenue, int Orders);
public record WeekdayPoint(string Day, decimal Revenue, int Orders);
public record ItemPerformance(int MenuItemId, string Name, string Category, int Quantity, decimal Revenue, int OrderCount);
public record CategoryPerformance(string Category, int Quantity, decimal Revenue);
public record TablePerformance(int TableNumber, int Bills, decimal Revenue);
public record PaymentBreakdown(string Method, int Bills, decimal Amount);
public record TopCustomer(int CustomerId, string Name, string Phone, int Visits, decimal Spent);

public record SalesReport(
    DateOnly From, DateOnly To, string Granularity,
    SalesKpis Kpis, SalesKpis? PreviousKpis,
    List<TimePoint> RevenueTrend, List<HourPoint> ByHour, List<WeekdayPoint> ByWeekday,
    List<ItemPerformance> TopItems, List<ItemPerformance> LeastItems, List<ItemPerformance> NeverOrdered,
    List<CategoryPerformance> ByCategory, List<TablePerformance> ByTable, List<PaymentBreakdown> ByPaymentMethod,
    List<TopCustomer> TopCustomers);

public record LiveSnapshot(decimal TodaySales, int TodayBills, int TodayOrders, int ActiveTables, int TotalTables,
    int PendingOrders, int PreparingOrders, int ReadyOrders, decimal OpenBillsValue);

// ---------- Combos & deals ----------
public record OfferItemDto(int MenuItemId, int? VariantId, string Name, string? VariantName, int Quantity, decimal UnitPrice, bool IsAvailable, bool IsVeg);

/// <summary>State: Live (can be ordered/shown now), Upcoming (StartsAt in future), Ended, Hidden (switched off).</summary>
public record OfferDto(
    int Id, OfferKind Kind, string Title, string? Description, string? ImageUrl, decimal? Price, decimal OriginalPrice,
    string? Badge, DateTime? StartsAt, DateTime? EndsAt, bool IsActive, int SortOrder, string State, bool IsOrderable, bool IsVeg,
    List<OfferItemDto> Items);

public record OfferItemInput([Range(1, int.MaxValue)] int MenuItemId, int? VariantId, [Range(1, 20)] int Quantity);

public record OfferUpsertRequest(
    OfferKind Kind,
    [Required, MaxLength(120)] string Title,
    [MaxLength(500)] string? Description,
    string? ImageUrl,
    [Range(0, 1_000_000)] decimal? Price,
    [MaxLength(40)] string? Badge,
    DateTime? StartsAt,
    DateTime? EndsAt,
    bool IsActive,
    int SortOrder,
    List<OfferItemInput>? Items);

// ---------- Invoice (customer-facing bill) ----------
public record InvoiceRestaurant(string Name, string? Address, string? Phone, string? GstNumber, string? LogoUrl, string CurrencySymbol, string? Footer);
public record InvoiceLine(string Name, string? Detail, int Quantity, decimal UnitPrice, decimal Total);
public record InvoiceDto(
    InvoiceRestaurant Restaurant, string? BillNumber, bool IsFinal, SessionStatus Status, BillPaymentStatus PaymentStatus, PaymentMethod? PaymentMethod,
    int TableNumber, string? CustomerName, string? CustomerPhone, DateTime OpenedAt, DateTime? ClosedAt, string TimeZone,
    List<InvoiceLine> Lines, int ItemCount, decimal Subtotal, decimal TaxPercent, decimal Cgst, decimal Sgst, decimal ServiceChargePercent,
    decimal ServiceCharge, decimal Discount, decimal Total, string ShareToken);

public record MyBillItem(string ShareToken, string? BillNumber, int TableNumber, DateTime OpenedAt, DateTime? ClosedAt, decimal Total,
    SessionStatus Status, BillPaymentStatus PaymentStatus);

// ---------- Sales reports ----------
public record ReportSummary(int Orders, int ActiveOrders, int ItemsSold, decimal OrderValue, int CancelledOrders);
public record OrderReportRow(int OrderId, DateTime CreatedAt, int TableNumber, string? CustomerName, string? CustomerPhone,
    string? BillNumber, int SessionId, string Items, int Quantity, decimal Amount, string OrderStatus, string PaymentStatus, string? PaymentMethod);
public record OrderReport(List<OrderReportRow> Rows, ReportSummary Summary, int Page, int PageSize);

public record BillReportSummary(int Bills, decimal PaidTotal, decimal PendingTotal, decimal TaxCollected, decimal Discounts, int CancelledBills);
public record BillReportRow(int SessionId, string? BillNumber, DateTime OpenedAt, DateTime? ClosedAt, int TableNumber,
    string? CustomerName, string? CustomerPhone, int OrderCount, int ItemCount, decimal Subtotal, decimal Tax, decimal ServiceCharge,
    decimal Discount, decimal Total, string PaymentStatus, string? PaymentMethod);
public record BillReport(List<BillReportRow> Rows, BillReportSummary Summary, int Page, int PageSize);
