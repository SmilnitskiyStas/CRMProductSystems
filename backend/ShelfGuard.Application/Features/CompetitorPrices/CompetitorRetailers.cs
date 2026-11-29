using System.Text;

namespace ShelfGuard.Application.Features.CompetitorPrices;

public static class CompetitorRetailers
{
    private static readonly IReadOnlyDictionary<string, string> IdByAlias =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["atb"] = "atb", ["атб"] = "atb", ["атб-маркет"] = "atb",
            ["novus"] = "novus", ["новус"] = "novus",
            ["fora"] = "fora", ["фора"] = "fora",
            ["varus"] = "varus", ["варус"] = "varus",
            ["silpo"] = "silpo", ["сільпо"] = "silpo",
            ["metro"] = "metro", ["метро"] = "metro",
            ["auchan"] = "auchan", ["ашан"] = "auchan",
            ["fozzy"] = "fozzy", ["фоззі"] = "fozzy",
        };

    public static IReadOnlyList<CompetitorRetailerDto> All { get; } = Array.AsReadOnly<CompetitorRetailerDto>(
    [
        new("atb", "АТБ"),
        new("novus", "NOVUS"),
        new("fora", "Фора"),
        new("varus", "VARUS"),
        new("silpo", "Сільпо"),
        new("metro", "METRO"),
        new("auchan", "Ашан"),
        new("fozzy", "FOZZY"),
    ]);

    public static string? ResolveId(string? retailer) =>
        string.IsNullOrWhiteSpace(retailer) ? null : IdByAlias.GetValueOrDefault(retailer.Trim());

    public static string? NormalizeCity(string? city)
    {
        if (string.IsNullOrWhiteSpace(city))
            return null;

        return string.Join(' ', city.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
            .Normalize(NormalizationForm.FormC);
    }
}
