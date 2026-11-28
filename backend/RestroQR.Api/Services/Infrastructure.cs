using QRCoder;

namespace RestroQR.Api.Services;

/// <summary>Where menu photos / logos are stored. Swap for a Cloudinary or S3 implementation in production.</summary>
public interface IImageStorage
{
    Task<string> SaveAsync(IFormFile file, CancellationToken ct);
}

public class LocalImageStorage(IWebHostEnvironment env) : IImageStorage
{
    private static readonly string[] Allowed = [".jpg", ".jpeg", ".png", ".webp"];
    public const long MaxBytes = 5 * 1024 * 1024;

    public async Task<string> SaveAsync(IFormFile file, CancellationToken ct)
    {
        if (file.Length == 0 || file.Length > MaxBytes) throw AppException.BadRequest("Image must be smaller than 5 MB.");
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!Allowed.Contains(ext)) throw AppException.BadRequest("Only JPG, PNG or WEBP images are allowed.");

        var dir = Path.Combine(env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot"), "uploads");
        Directory.CreateDirectory(dir);
        var name = $"{Guid.NewGuid():N}{ext}";
        await using var fs = File.Create(Path.Combine(dir, name));
        await file.CopyToAsync(fs, ct);
        return $"/uploads/{name}";
    }
}

public static class QrGenerator
{
    public static byte[] Png(string text, int pixelsPerModule = 12)
    {
        using var gen = new QRCodeGenerator();
        using var data = gen.CreateQrCode(text, QRCodeGenerator.ECCLevel.Q);
        return new PngByteQRCode(data).GetGraphic(pixelsPerModule);
    }

    public static string Svg(string text)
    {
        using var gen = new QRCodeGenerator();
        using var data = gen.CreateQrCode(text, QRCodeGenerator.ECCLevel.Q);
        return new SvgQRCode(data).GetGraphic(10);
    }

    /// <summary>Unguessable 16-char token for table QR links.</summary>
    public static string NewToken() =>
        Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(12))
            .Replace('+', 'x').Replace('/', 'y').TrimEnd('=');
}
