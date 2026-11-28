using System.Globalization;
using QuestPDF.Drawing;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using RestroQR.Api.Domain;
using RestroQR.Api.Dtos;

namespace RestroQR.Api.Services;

/// <summary>Builds the bill as a PDF (receipt-width page), matching the on-screen invoice.</summary>
public static class InvoicePdf
{
    private const string Font = "Noto Sans";
    private static int _initialized;

    /// <summary>Call once at startup. QuestPDF's Community licence is free for businesses under USD 1M yearly revenue.</summary>
    public static void Initialize(string contentRoot)
    {
        if (Interlocked.Exchange(ref _initialized, 1) == 1) return;
        QuestPDF.Settings.License = LicenseType.Community;
        foreach (var file in new[] { "NotoSans-Regular.ttf", "NotoSans-Bold.ttf" })
        {
            var path = Path.Combine(contentRoot, "Fonts", file);
            if (File.Exists(path))
            {
                using var stream = File.OpenRead(path);
                FontManager.RegisterFont(stream);
            }
        }
    }

    public static byte[] Generate(InvoiceDto inv)
    {
        var tz = TimeHelper.Zone(inv.TimeZone);
        var when = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(inv.ClosedAt ?? inv.OpenedAt, DateTimeKind.Utc), tz);
        var cur = inv.Restaurant.CurrencySymbol;
        var inr = CultureInfo.GetCultureInfo("en-IN");
        string N(decimal v) => v.ToString("#,##0.00", inr);

        var (stamp, stampColor) = inv.PaymentStatus switch
        {
            BillPaymentStatus.Paid => ($"PAID{(inv.PaymentMethod is { } m ? " · " + (m == PaymentMethod.Upi ? "UPI" : m.ToString().ToUpperInvariant()) : "")}", "#047857"),
            BillPaymentStatus.Cancelled => ("CANCELLED", "#be123c"),
            BillPaymentStatus.Refunded => ("REFUNDED", "#0369a1"),
            _ => ("PAYMENT PENDING", "#b45309"),
        };

        return Document.Create(doc => doc.Page(page =>
        {
            // 80 mm receipt width, height grows with content.
            page.ContinuousSize(80, Unit.Millimetre);
            page.Margin(5, Unit.Millimetre);
            page.DefaultTextStyle(t => t.FontFamily(Font).FontSize(8).FontColor("#18181b"));

            page.Content().Column(col =>
            {
                col.Spacing(2);
                col.Item().AlignCenter().Text(inv.Restaurant.Name).FontSize(13).Bold();
                if (!string.IsNullOrWhiteSpace(inv.Restaurant.Address)) col.Item().AlignCenter().Text(inv.Restaurant.Address).FontSize(7).FontColor("#52525b");
                var contact = string.Join(" · ", new[] { inv.Restaurant.Phone is { Length: > 0 } p ? $"Ph: {p}" : null, inv.Restaurant.GstNumber is { Length: > 0 } g ? $"GSTIN: {g}" : null }.Where(x => x is not null));
                if (contact.Length > 0) col.Item().AlignCenter().Text(contact).FontSize(7).FontColor("#52525b");
                col.Item().PaddingTop(3).AlignCenter().Text(inv.IsFinal ? "TAX INVOICE" : "RUNNING BILL (NOT FINAL)").FontSize(7).Bold().LetterSpacing(0.15f).FontColor("#71717a");

                col.Item().PaddingVertical(4).LineHorizontal(0.5f).LineColor("#d4d4d8");

                void Meta(string k, string v) => col.Item().Row(r => { r.RelativeItem().Text(k).FontColor("#71717a"); r.RelativeItem().AlignRight().Text(v); });
                Meta("Bill no.", inv.BillNumber ?? "—");
                Meta("Date", when.ToString("dd MMM yyyy, h:mm tt", CultureInfo.InvariantCulture));
                Meta("Table", inv.TableNumber.ToString());
                if (inv.CustomerName is not null) Meta("Guest", inv.CustomerPhone is null ? inv.CustomerName : $"{inv.CustomerName} · {inv.CustomerPhone}");

                col.Item().PaddingVertical(4).LineHorizontal(0.5f).LineColor("#d4d4d8");

                col.Item().Table(t =>
                {
                    t.ColumnsDefinition(c => { c.RelativeColumn(5); c.RelativeColumn(1.2f); c.RelativeColumn(2.4f); c.RelativeColumn(2.6f); });
                    t.Header(h =>
                    {
                        static IContainer H(IContainer c) => c.PaddingBottom(3);
                        h.Cell().Element(H).Text("ITEM").FontSize(6.5f).Bold().FontColor("#71717a");
                        h.Cell().Element(H).AlignCenter().Text("QTY").FontSize(6.5f).Bold().FontColor("#71717a");
                        h.Cell().Element(H).AlignRight().Text("RATE").FontSize(6.5f).Bold().FontColor("#71717a");
                        h.Cell().Element(H).AlignRight().Text("AMOUNT").FontSize(6.5f).Bold().FontColor("#71717a");
                    });
                    foreach (var l in inv.Lines)
                    {
                        t.Cell().PaddingVertical(1.5f).Column(c =>
                        {
                            c.Item().Text(l.Name).SemiBold();
                            if (l.Detail is not null) c.Item().Text(l.Detail).FontSize(6.5f).FontColor("#71717a");
                        });
                        t.Cell().PaddingVertical(1.5f).AlignCenter().Text(l.Quantity.ToString());
                        t.Cell().PaddingVertical(1.5f).AlignRight().Text(N(l.UnitPrice));
                        t.Cell().PaddingVertical(1.5f).AlignRight().Text(N(l.Total)).SemiBold();
                    }
                });

                col.Item().PaddingVertical(4).LineHorizontal(0.5f).LineColor("#d4d4d8");

                void Sum(string k, string v) => col.Item().Row(r => { r.RelativeItem().Text(k).FontColor("#52525b"); r.ConstantItem(70).AlignRight().Text(v); });
                Sum($"Subtotal ({inv.ItemCount} item{(inv.ItemCount == 1 ? "" : "s")})", N(inv.Subtotal));
                if (inv.Cgst > 0) Sum($"CGST @ {inv.TaxPercent / 2:0.##}%", N(inv.Cgst));
                if (inv.Sgst > 0) Sum($"SGST @ {inv.TaxPercent / 2:0.##}%", N(inv.Sgst));
                if (inv.ServiceCharge > 0) Sum($"Service charge @ {inv.ServiceChargePercent:0.##}%", N(inv.ServiceCharge));
                if (inv.Discount > 0) Sum("Discount", "− " + N(inv.Discount));

                col.Item().PaddingTop(4).Background("#f4f4f5").Padding(5).Row(r =>
                {
                    r.RelativeItem().AlignMiddle().Text("TOTAL").Bold();
                    r.RelativeItem().AlignRight().Text($"{cur}{N(inv.Total)}").FontSize(13).Bold();
                });
                col.Item().Text(AmountInWords(inv.Total)).FontSize(6.5f).Italic().FontColor("#71717a");

                col.Item().PaddingTop(6).AlignCenter().Border(1).BorderColor(stampColor).PaddingVertical(2).PaddingHorizontal(6)
                    .Text(stamp).FontSize(8).Bold().LetterSpacing(0.15f).FontColor(stampColor);
                if (!inv.IsFinal) col.Item().PaddingTop(3).AlignCenter().Text("Amounts may change if more items are ordered.").FontSize(6.5f).FontColor("#71717a");

                col.Item().PaddingVertical(4).LineHorizontal(0.5f).LineColor("#d4d4d8");
                col.Item().AlignCenter().Text(inv.Restaurant.Footer ?? "Thank you! Visit again.").FontSize(7.5f).FontColor("#52525b");
            });
        })).GeneratePdf();
    }

    /// <summary>"Rupees One Thousand Ninety and Paise Ninety Five Only" (Indian numbering).</summary>
    public static string AmountInWords(decimal amount)
    {
        string[] ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
            "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
        string[] tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
        string Two(long n) => n < 20 ? ones[n] : tens[n / 10] + (n % 10 > 0 ? " " + ones[n % 10] : "");
        string Three(long n) => n >= 100 ? ones[n / 100] + " Hundred" + (n % 100 > 0 ? " " + Two(n % 100) : "") : Two(n);
        string Words(long n)
        {
            if (n == 0) return "Zero";
            var parts = new List<string>();
            if (n >= 10_000_000) { parts.Add(Words(n / 10_000_000) + " Crore"); n %= 10_000_000; }
            if (n >= 100_000) { parts.Add(Two(n / 100_000) + " Lakh"); n %= 100_000; }
            if (n >= 1000) { parts.Add(Two(n / 1000) + " Thousand"); n %= 1000; }
            if (n > 0) parts.Add(Three(n));
            return string.Join(" ", parts);
        }
        var rupees = (long)Math.Floor(amount);
        var paise = (long)Math.Round((amount - rupees) * 100);
        return $"Rupees {Words(rupees)}{(paise > 0 ? " and Paise " + Two(paise) : "")} Only";
    }
}
