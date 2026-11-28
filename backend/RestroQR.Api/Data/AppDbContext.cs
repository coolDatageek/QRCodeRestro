using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Domain;

namespace RestroQR.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<RestaurantSettings> Settings => Set<RestaurantSettings>();
    public DbSet<StaffUser> StaffUsers => Set<StaffUser>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<MenuItem> MenuItems => Set<MenuItem>();
    public DbSet<MenuItemVariant> MenuItemVariants => Set<MenuItemVariant>();
    public DbSet<DiningTable> Tables => Set<DiningTable>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<TableSession> Sessions => Set<TableSession>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Offer> Offers => Set<Offer>();
    public DbSet<OfferItem> OfferItems => Set<OfferItem>();

    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        b.Properties<decimal>().HavePrecision(12, 2);
        // Enums stored as readable text in the database.
        b.Properties<StaffRole>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<OrderStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<SessionStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<PaymentMethod>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<PaymentStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<BillPaymentStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<OfferKind>().HaveConversion<string>().HaveMaxLength(20);
    }

    protected override void OnModelCreating(ModelBuilder m)
    {
        m.Entity<RestaurantSettings>(e =>
        {
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.Name).HasMaxLength(120);
            e.Property(x => x.CurrencySymbol).HasMaxLength(5);
            e.Property(x => x.TimeZone).HasMaxLength(64);
            e.Property(x => x.LogoUrl).HasMaxLength(500);
            e.Property(x => x.CoverImageUrl).HasMaxLength(500);
            e.Property(x => x.ClosedMessage).HasMaxLength(200);
        });

        m.Entity<StaffUser>(e =>
        {
            e.HasIndex(x => x.Email).IsUnique();
            e.Property(x => x.Email).HasMaxLength(200);
            e.Property(x => x.Name).HasMaxLength(120);
        });

        m.Entity<Category>(e => e.Property(x => x.Name).HasMaxLength(80));

        m.Entity<MenuItem>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(120);
            e.Property(x => x.Description).HasMaxLength(500);
            e.HasOne(x => x.Category).WithMany(c => c.Items).HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Variants).WithOne().HasForeignKey(v => v.MenuItemId).OnDelete(DeleteBehavior.Cascade);
        });

        m.Entity<MenuItemVariant>(e => e.Property(x => x.Name).HasMaxLength(60));

        m.Entity<DiningTable>(e =>
        {
            e.HasIndex(x => x.Number).IsUnique();
            e.HasIndex(x => x.QrToken).IsUnique();
            e.Property(x => x.QrToken).HasMaxLength(64);
            e.Property(x => x.Label).HasMaxLength(60);
        });

        m.Entity<Customer>(e =>
        {
            e.HasIndex(x => x.Phone).IsUnique();
            e.Property(x => x.Phone).HasMaxLength(20);
            e.Property(x => x.Name).HasMaxLength(120);
        });

        m.Entity<TableSession>(e =>
        {
            e.HasOne(x => x.Table).WithMany().HasForeignKey(x => x.TableId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.SetNull);
            e.HasMany(x => x.Orders).WithOne(o => o.Session).HasForeignKey(o => o.SessionId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.Payments).WithOne().HasForeignKey(p => p.SessionId).OnDelete(DeleteBehavior.Cascade);
            // Only one active (non-closed) session per table.
            e.HasIndex(x => x.TableId).IsUnique().HasFilter("\"Status\" <> 'Closed'").HasDatabaseName("IX_Sessions_OneActivePerTable");
            e.HasIndex(x => x.ClosedAt);
            e.HasIndex(x => x.PaymentStatus);
            e.HasIndex(x => x.ShareToken).IsUnique();
            e.Property(x => x.ShareToken).HasMaxLength(64);
            e.Property(x => x.BillNumber).HasMaxLength(30);
        });

        m.Entity<Order>(e =>
        {
            e.HasOne(x => x.Table).WithMany().HasForeignKey(x => x.TableId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.SetNull);
            e.HasMany(x => x.Items).WithOne().HasForeignKey(i => i.OrderId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => x.CreatedAt);
            e.HasIndex(x => x.Status);
            e.Property(x => x.Note).HasMaxLength(300);
        });

        m.Entity<OrderItem>(e =>
        {
            e.HasOne(x => x.MenuItem).WithMany().HasForeignKey(x => x.MenuItemId).IsRequired(false).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Offer>().WithMany().HasForeignKey(x => x.OfferId).IsRequired(false).OnDelete(DeleteBehavior.SetNull);
            e.Property(x => x.ItemName).HasMaxLength(120);
            e.Property(x => x.VariantName).HasMaxLength(60);
            e.Property(x => x.Note).HasMaxLength(200);
        });

        m.Entity<Offer>(e =>
        {
            e.Property(x => x.Title).HasMaxLength(120);
            e.Property(x => x.Description).HasMaxLength(500);
            e.Property(x => x.Badge).HasMaxLength(40);
            e.Property(x => x.ImageUrl).HasMaxLength(500);
            e.HasMany(x => x.Items).WithOne().HasForeignKey(i => i.OfferId).OnDelete(DeleteBehavior.Cascade);
        });
        m.Entity<OfferItem>(e => e.HasOne(x => x.MenuItem).WithMany().HasForeignKey(x => x.MenuItemId).OnDelete(DeleteBehavior.Cascade));

        m.Entity<Payment>(e =>
        {
            e.Property(x => x.Gateway).HasMaxLength(30);
            e.Property(x => x.GatewayOrderId).HasMaxLength(100);
            e.Property(x => x.GatewayPaymentId).HasMaxLength(100);
        });
    }
}
