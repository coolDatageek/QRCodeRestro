using Microsoft.EntityFrameworkCore;
using RestroQR.Api.Domain;
using RestroQR.Api.Services;

namespace RestroQR.Api.Data;

public class SeedOptions
{
    public string OwnerEmail { get; set; } = "owner@restro.local";
    public string OwnerPassword { get; set; } = "";
    public string OwnerName { get; set; } = "Owner";
    /// <summary>Generates ~60 days of fake orders so the sales dashboard has something to show. Development only.</summary>
    public bool DemoData { get; set; }
    public int DemoDays { get; set; } = 60;
}

public static class Seeder
{
    public static async Task RunAsync(AppDbContext db, SeedOptions o, ILogger log)
    {
        if (!await db.Settings.AnyAsync())
            db.Settings.Add(new RestaurantSettings { Name = "Spice Route Kitchen", Tagline = "Scan • Order • Enjoy", TaxPercent = 5 });

        if (!await db.StaffUsers.AnyAsync())
        {
            // No password configured: create a random one and print it once, instead of refusing to start.
            var generated = string.IsNullOrWhiteSpace(o.OwnerPassword);
            var password = generated
                ? "Owner-" + Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(9)).Replace('+', 'x').Replace('/', 'y')
                : o.OwnerPassword;
            db.StaffUsers.Add(new StaffUser
            {
                Name = o.OwnerName, Email = o.OwnerEmail.Trim().ToLowerInvariant(),
                PasswordHash = BCrypt.Net.BCrypt.HashPassword(password), Role = StaffRole.Owner,
            });
            if (generated)
                log.LogWarning("==== FIRST OWNER LOGIN ====  Email: {Email}  Password: {Password}  (no Seed__OwnerPassword was set; change it in Settings after logging in)",
                    o.OwnerEmail, password);
            else
                log.LogWarning("Created owner account {Email}. Change the password after first login.", o.OwnerEmail);
        }

        var freshMenu = !await db.Categories.AnyAsync();
        if (freshMenu) SeedMenu(db);

        if (!await db.Tables.AnyAsync())
            for (var i = 1; i <= 12; i++)
                db.Tables.Add(new DiningTable { Number = i, Capacity = i <= 8 ? 4 : 6, QrToken = QrGenerator.NewToken() });

        await db.SaveChangesAsync();

        // A brand-new database gets the sample menu with photos and a few combos/deals so the app isn't empty.
        // The owner edits or deletes them from the dashboard. Existing data is never touched.
        if (freshMenu || o.DemoData) await ApplySamplePhotosAsync(db);
        if (freshMenu && !await db.Offers.AnyAsync()) await SeedSampleOffersAsync(db);

        if (o.DemoData && !await db.Orders.AnyAsync())
        {
            log.LogInformation("Generating {Days} days of demo sales data...", o.DemoDays);
            await SeedDemoSalesAsync(db, o.DemoDays);
        }
    }

    /// <summary>
    /// Dev only: gives the sample dishes stock photos (frontend/public/menu-samples, see CREDITS.md there).
    /// Only fills dishes that have no photo yet, so photos uploaded by the owner are never replaced.
    /// </summary>
    private static async Task ApplySamplePhotosAsync(AppDbContext db)
    {
        static string Slug(string name) => System.Text.RegularExpressions.Regex.Replace(name.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        string[] withPhotos =
        [
            "Paneer Tikka", "Veg Spring Rolls", "Chicken 65", "Hara Bhara Kebab", "Fish Amritsari", "Paneer Butter Masala",
            "Dal Makhani", "Butter Chicken", "Kadai Veg", "Mutton Rogan Josh", "Butter Naan", "Garlic Naan", "Tandoori Roti",
            "Jeera Rice", "Chicken Biryani", "Veg Biryani", "Veg Hakka Noodles", "Chilli Chicken", "Veg Manchurian",
            "Gulab Jamun", "Rasmalai", "Brownie with Ice Cream", "Masala Chaas", "Sweet Lassi", "Fresh Lime Soda",
            "Cold Coffee", "Masala Chai",
        ];
        foreach (var item in await db.MenuItems.Where(m => m.ImageUrl == null && withPhotos.Contains(m.Name)).ToListAsync())
            item.ImageUrl = $"/menu-samples/{Slug(item.Name)}.jpg";

        var settings = await db.Settings.FirstOrDefaultAsync();
        if (settings is not null && settings.CoverImageUrl is null) settings.CoverImageUrl = "/menu-samples/hero.jpg";
        await db.SaveChangesAsync();
    }

    private static async Task SeedSampleOffersAsync(AppDbContext db)
    {
        var items = await db.MenuItems.Include(m => m.Variants).ToDictionaryAsync(m => m.Name);
        OfferItem I(string name, int qty = 1, string? variant = null) => new()
        {
            MenuItemId = items[name].Id, Quantity = qty,
            VariantId = variant is null ? null : items[name].Variants.First(v => v.Name == variant).Id,
        };
        db.Offers.AddRange(
            new Offer
            {
                Kind = OfferKind.Combo, Title = "Butter Chicken Feast", Badge = "Best value", Price = 749, SortOrder = 1,
                Description = "Butter Chicken (Full), 2 Butter Naan, Jeera Rice and a Sweet Lassi.", ImageUrl = "/menu-samples/butter-chicken.jpg",
                Items = [I("Butter Chicken", 1, "Full"), I("Butter Naan", 2), I("Jeera Rice"), I("Sweet Lassi")],
            },
            new Offer
            {
                Kind = OfferKind.Combo, Title = "Veg Thali Combo", Badge = "Pure veg", Price = 499, SortOrder = 2,
                Description = "Paneer Butter Masala, Dal Makhani, 2 Tandoori Roti and Gulab Jamun.", ImageUrl = "/menu-samples/paneer-butter-masala.jpg",
                Items = [I("Paneer Butter Masala", 1, "Half"), I("Dal Makhani", 1, "Half"), I("Tandoori Roti", 2), I("Gulab Jamun")],
            },
            new Offer
            {
                Kind = OfferKind.Deal, Title = "Weekend Dessert Fest", Badge = "20% OFF", SortOrder = 3,
                Description = "20% off all desserts every Saturday and Sunday.", ImageUrl = "/menu-samples/brownie-with-ice-cream.jpg",
                StartsAt = DateTime.UtcNow.AddDays(7),
            });
        await db.SaveChangesAsync();
    }

    private static void SeedMenu(AppDbContext db)
    {
        static MenuItem I(string name, decimal price, bool veg, string desc, bool best = false, params (string, decimal)[] variants)
        {
            var m = new MenuItem { Name = name, Price = price, IsVeg = veg, Description = desc, IsBestseller = best };
            m.Variants.AddRange(variants.Select(v => new MenuItemVariant { Name = v.Item1, Price = v.Item2 }));
            return m;
        }

        var cats = new[]
        {
            new Category { Name = "Starters", SortOrder = 1, Items =
            [
                I("Paneer Tikka", 260, true, "Cottage cheese cubes marinated in spiced yoghurt, char-grilled.", true),
                I("Veg Spring Rolls", 180, true, "Crispy rolls stuffed with seasoned vegetables."),
                I("Chicken 65", 280, false, "Spicy deep-fried chicken with curry leaves.", true),
                I("Hara Bhara Kebab", 220, true, "Spinach and green pea patties."),
                I("Fish Amritsari", 340, false, "Gram-flour battered fish, Punjabi style."),
            ]},
            new Category { Name = "Main Course", SortOrder = 2, Items =
            [
                I("Paneer Butter Masala", 240, true, "Paneer in a rich tomato-butter gravy.", true, ("Half", 240), ("Full", 380)),
                I("Dal Makhani", 220, true, "Slow-cooked black lentils with cream.", false, ("Half", 220), ("Full", 340)),
                I("Butter Chicken", 320, false, "Tandoori chicken in creamy tomato gravy.", true, ("Half", 320), ("Full", 520)),
                I("Kadai Veg", 230, true, "Mixed vegetables tossed with kadai masala."),
                I("Mutton Rogan Josh", 420, false, "Kashmiri-style slow-cooked mutton curry."),
            ]},
            new Category { Name = "Breads & Rice", SortOrder = 3, Items =
            [
                I("Butter Naan", 60, true, "Soft leavened bread with butter.", true),
                I("Garlic Naan", 70, true, "Naan topped with garlic and coriander."),
                I("Tandoori Roti", 30, true, "Whole-wheat bread from the tandoor."),
                I("Jeera Rice", 160, true, "Basmati rice tempered with cumin."),
                I("Chicken Biryani", 300, false, "Hyderabadi dum biryani with raita.", true, ("Regular", 300), ("Family", 650)),
                I("Veg Biryani", 240, true, "Fragrant rice with vegetables and spices."),
            ]},
            new Category { Name = "Chinese", SortOrder = 4, Items =
            [
                I("Veg Hakka Noodles", 190, true, "Wok-tossed noodles with vegetables."),
                I("Chilli Chicken", 270, false, "Indo-Chinese style, dry or gravy.", false, ("Dry", 270), ("Gravy", 280)),
                I("Veg Manchurian", 210, true, "Vegetable dumplings in Manchurian sauce."),
            ]},
            new Category { Name = "Desserts", SortOrder = 5, Items =
            [
                I("Gulab Jamun", 90, true, "Two warm milk dumplings in sugar syrup."),
                I("Rasmalai", 120, true, "Soft cottage cheese discs in saffron milk."),
                I("Brownie with Ice Cream", 180, true, "Warm chocolate brownie, vanilla scoop."),
            ]},
            new Category { Name = "Beverages", SortOrder = 6, Items =
            [
                I("Masala Chaas", 60, true, "Spiced buttermilk."),
                I("Sweet Lassi", 90, true, "Thick Punjabi lassi.", true),
                I("Fresh Lime Soda", 80, true, "Sweet, salted or mixed.", false, ("Sweet", 80), ("Salted", 80), ("Mixed", 80)),
                I("Cold Coffee", 140, true, "Blended with ice cream."),
                I("Masala Chai", 40, true, "Ginger-cardamom tea."),
            ]},
        };
        for (var c = 0; c < cats.Length; c++)
            for (var i = 0; i < cats[c].Items.Count; i++) cats[c].Items[i].SortOrder = i + 1;
        db.Categories.AddRange(cats);
    }

    private static async Task SeedDemoSalesAsync(AppDbContext db, int days)
    {
        var rnd = new Random(42);
        var settings = await db.Settings.FirstAsync();
        var zone = TimeHelper.Zone(settings.TimeZone);
        var items = await db.MenuItems.Include(m => m.Variants).ToListAsync();
        var tables = await db.Tables.ToListAsync();

        // Popularity weights so some dishes clearly sell more than others.
        var weights = items.Select(m => m.IsBestseller ? 8 : m.Price < 100 ? 5 : rnd.Next(1, 4)).ToArray();
        var totalWeight = weights.Sum();
        MenuItem PickItem()
        {
            var r = rnd.Next(totalWeight);
            for (var i = 0; i < items.Count; i++) { r -= weights[i]; if (r < 0) return items[i]; }
            return items[^1];
        }

        string[] first = ["Aarav", "Vivaan", "Aditya", "Ananya", "Diya", "Ishaan", "Kavya", "Rohan", "Priya", "Arjun", "Sneha", "Rahul", "Neha", "Karan", "Pooja", "Vikram", "Meera", "Siddharth", "Riya", "Aman"];
        string[] last = ["Sharma", "Verma", "Patel", "Gupta", "Singh", "Reddy", "Nair", "Iyer", "Mehta", "Kapoor"];
        var customers = Enumerable.Range(0, 80).Select(i => new Customer
        {
            Name = $"{first[rnd.Next(first.Length)]} {last[rnd.Next(last.Length)]}",
            Phone = $"9{rnd.Next(100000000, 999999999)}",
            CreatedAt = DateTime.UtcNow.AddDays(-days - 1),
        }).DistinctBy(c => c.Phone).ToList();
        db.Customers.AddRange(customers);
        await db.SaveChangesAsync();

        int[] hours = [12, 13, 13, 14, 14, 15, 19, 20, 20, 21, 21, 22, 17, 18];
        PaymentMethod[] methods = [PaymentMethod.Upi, PaymentMethod.Upi, PaymentMethod.Upi, PaymentMethod.Cash, PaymentMethod.Cash, PaymentMethod.Card];
        var today = TimeHelper.Today(settings.TimeZone);

        for (var d = days; d >= 1; d--)
        {
            var date = today.AddDays(-d);
            var weekend = date.DayOfWeek is DayOfWeek.Friday or DayOfWeek.Saturday or DayOfWeek.Sunday;
            var billsToday = rnd.Next(weekend ? 22 : 12, weekend ? 36 : 24);

            for (var b = 0; b < billsToday; b++)
            {
                var localStart = date.ToDateTime(new TimeOnly(hours[rnd.Next(hours.Length)], rnd.Next(60)));
                var openedUtc = TimeZoneInfo.ConvertTimeToUtc(localStart, zone);
                // 70% of bills belong to a known customer, which creates repeat visitors.
                var customer = rnd.NextDouble() < 0.7 ? customers[rnd.Next(customers.Count)] : null;
                var session = new TableSession
                {
                    TableId = tables[rnd.Next(tables.Count)].Id, Customer = customer, OpenedAt = openedUtc, Status = SessionStatus.Closed,
                };

                var orderCount = rnd.NextDouble() < 0.3 ? 2 : 1;
                for (var k = 0; k < orderCount; k++)
                {
                    var created = openedUtc.AddMinutes(k * rnd.Next(15, 35));
                    var order = new Order
                    {
                        TableId = session.TableId, Customer = customer, CreatedAt = created, UpdatedAt = created.AddMinutes(20),
                        Status = rnd.NextDouble() < 0.03 ? OrderStatus.Cancelled : OrderStatus.Served,
                    };
                    var lineCount = rnd.Next(1, 5);
                    for (var l = 0; l < lineCount; l++)
                    {
                        var item = PickItem();
                        var variant = item.Variants.Count > 0 ? item.Variants[rnd.Next(item.Variants.Count)] : null;
                        var price = variant?.Price ?? item.Price;
                        var qty = item.Price < 100 ? rnd.Next(1, 4) : rnd.Next(1, 3);
                        if (order.Items.Any(x => x.MenuItemId == item.Id && x.VariantName == variant?.Name)) continue;
                        order.Items.Add(new OrderItem
                        {
                            MenuItemId = item.Id, ItemName = item.Name, VariantName = variant?.Name, UnitPrice = price,
                            Quantity = qty, LineTotal = price * qty,
                        });
                    }
                    order.Subtotal = order.Items.Sum(i => i.LineTotal);
                    session.Orders.Add(order);
                }

                var subtotal = session.Orders.Where(o => o.Status != OrderStatus.Cancelled).Sum(o => o.Subtotal);
                session.Subtotal = subtotal;
                session.TaxAmount = OrderingService.Money(subtotal * settings.TaxPercent / 100);
                session.ServiceCharge = OrderingService.Money(subtotal * settings.ServiceChargePercent / 100);
                session.Discount = rnd.NextDouble() < 0.1 ? Math.Round(subtotal * 0.1m) : 0;
                session.Total = session.Subtotal + session.TaxAmount + session.ServiceCharge - session.Discount;
                session.ClosedAt = session.Orders.Max(o => o.CreatedAt).AddMinutes(rnd.Next(30, 70));
                session.PaymentMethod = methods[rnd.Next(methods.Length)];
                session.PaymentStatus = BillPaymentStatus.Paid;
                if (session.Total > 0)
                {
                    session.Payments.Add(new Payment { Method = session.PaymentMethod.Value, Amount = session.Total, Gateway = "manual", CreatedAt = session.ClosedAt.Value });
                    if (customer is not null)
                    {
                        customer.VisitCount++;
                        customer.TotalSpent += session.Total;
                        if (customer.LastVisitAt is null || customer.LastVisitAt < session.ClosedAt) customer.LastVisitAt = session.ClosedAt;
                    }
                }
                db.Sessions.Add(session);
            }

            await db.SaveChangesAsync();
        }

        // Bill numbers need the generated ids.
        foreach (var s in await db.Sessions.Where(s => s.BillNumber == null && s.Status == SessionStatus.Closed).ToListAsync())
            s.BillNumber = $"B{TimeZoneInfo.ConvertTimeFromUtc(s.ClosedAt!.Value, zone):yyMMdd}-{s.Id}";
        await db.SaveChangesAsync();
    }
}
