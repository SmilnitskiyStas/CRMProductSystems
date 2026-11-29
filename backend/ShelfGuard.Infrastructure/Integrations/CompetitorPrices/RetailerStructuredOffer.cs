using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ShelfGuard.Infrastructure.Integrations.CompetitorPrices;

internal sealed partial record RetailerStructuredOffer(decimal? Price, string Status)
{
    private static readonly string[] GtinFields = ["gtin", "gtin8", "gtin12", "gtin13", "gtin14"];

    public static RetailerStructuredOffer? Read(string html, string expectedGtin)
    {
        var products = new List<(RetailerStructuredOffer? Offer, bool Identified)>();
        foreach (Match script in StructuredDataScript().Matches(html))
        {
            try
            {
                using var document = JsonDocument.Parse(script.Groups["json"].Value);
                AddProducts(document.RootElement, products, expectedGtin);
            }
            catch (JsonException)
            {
                // Other structured-data blocks can still contain the product.
            }
        }

        var identified = products.Where(product => product.Identified).ToArray();
        if (identified.Length == 1)
            return identified[0].Offer;

        return identified.Length == 0 && products.Count == 1 ? products[0].Offer : null;
    }

    private static void AddProducts(JsonElement block,
        List<(RetailerStructuredOffer? Offer, bool Identified)> products, string expectedGtin)
    {
        if (block.ValueKind == JsonValueKind.Array)
        {
            foreach (var node in block.EnumerateArray())
                AddProducts(node, products, expectedGtin);
            return;
        }

        if (block.ValueKind != JsonValueKind.Object)
            return;

        if (block.TryGetProperty("@graph", out var graph))
            AddProducts(graph, products, expectedGtin);

        if (!IsType(block, "Product"))
            return;

        var codes = GtinFields.Select(field => GetText(block, field)).OfType<string>().ToArray();
        var identified = codes.Any(code => RetailerPriceSource.NormalizeGtin(code) == expectedGtin);
        products.Add((codes.Length == 0 || identified ? ReadOffer(block) : null, identified));
    }

    private static RetailerStructuredOffer? ReadOffer(JsonElement product)
    {
        if (!product.TryGetProperty("offers", out var offer))
            return null;

        if (offer.ValueKind == JsonValueKind.Array && offer.GetArrayLength() == 1)
            offer = offer[0];

        if (offer.ValueKind != JsonValueKind.Object || !IsType(offer, "Offer"))
            return null;

        var currency = GetText(offer, "priceCurrency");
        decimal? price = string.Equals(currency, "UAH", StringComparison.OrdinalIgnoreCase) &&
            decimal.TryParse(GetText(offer, "price"), NumberStyles.AllowDecimalPoint,
                CultureInfo.InvariantCulture, out var amount) && amount > 0 ? amount : null;

        return SchemaValue(GetText(offer, "availability")) switch
        {
            "InStock" or "LimitedAvailability" or "OnlineOnly" when price.HasValue =>
                new(price, "available"),
            "OutOfStock" or "SoldOut" or "Discontinued" => new(price, "outOfStock"),
            _ => null
        };
    }

    private static bool IsType(JsonElement node, string type) =>
        node.TryGetProperty("@type", out var value) &&
        (value.ValueKind == JsonValueKind.String && SchemaValue(value.GetString()) == type ||
         value.ValueKind == JsonValueKind.Array && value.EnumerateArray().Any(element =>
             element.ValueKind == JsonValueKind.String && SchemaValue(element.GetString()) == type));

    private static string? GetText(JsonElement element, string property)
    {
        if (!element.TryGetProperty(property, out var value))
            return null;

        return value.ValueKind switch
        {
            JsonValueKind.String => value.GetString(),
            JsonValueKind.Number => value.GetRawText(),
            _ => null
        };
    }

    private static string? SchemaValue(string? value) =>
        value?.Replace("https://schema.org/", "", StringComparison.Ordinal)
            .Replace("http://schema.org/", "", StringComparison.Ordinal);

    [GeneratedRegex(
        """<script\b[^>]*\btype\s*=\s*["']application/ld\+json["'][^>]*>(?<json>.*?)</script\s*>""",
        RegexOptions.IgnoreCase | RegexOptions.Singleline,
        matchTimeoutMilliseconds: 300)]
    private static partial Regex StructuredDataScript();
}
