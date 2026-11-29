namespace ShelfGuard.Infrastructure.Integrations.CompetitorPrices;

public sealed class CompetitorPriceSourceOptions
{
    public List<CompetitorPriceObservation> Observations { get; set; } = [];
    public List<CompetitorProductPage> ProductPages { get; set; } = [];
    public List<CompetitorPromotionObservation> Promotions { get; set; } = [];
}

public sealed class CompetitorPriceObservation
{
    public string Barcode { get; set; } = "";
    public string Retailer { get; set; } = "";
    public string? City { get; set; }
    public decimal? Price { get; set; }
    public string Currency { get; set; } = "UAH";
    public string? Url { get; set; }
    public string Status { get; set; } = "available";
    public DateTimeOffset CheckedAt { get; set; }
    public DateTimeOffset? ValidUntil { get; set; }
}

public sealed class CompetitorProductPage
{
    public string Barcode { get; set; } = "";
    public string Retailer { get; set; } = "";
    public string? City { get; set; }
    public string Url { get; set; } = "";
    public bool Enabled { get; set; }
}

public sealed class CompetitorPromotionObservation
{
    public string Barcode { get; set; } = "";
    public string Retailer { get; set; } = "";
    public string? City { get; set; }
    public decimal Price { get; set; }
    public string Currency { get; set; } = "UAH";
    public decimal? RegularPrice { get; set; }
    public DateTimeOffset? StartsAt { get; set; }
    public DateTimeOffset EndsAt { get; set; }
    public string? Title { get; set; }
    public string? Url { get; set; }
}
