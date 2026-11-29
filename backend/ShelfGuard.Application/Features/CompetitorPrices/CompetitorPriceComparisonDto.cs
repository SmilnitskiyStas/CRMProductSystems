namespace ShelfGuard.Application.Features.CompetitorPrices;

public sealed record CompetitorPriceComparisonDto(
    Guid ItemId,
    string ItemName,
    IReadOnlyList<string> Barcodes,
    decimal? OwnPrice,
    string Currency,
    IReadOnlyList<CompetitorPriceOffer> Offers);

public sealed record CompetitorPriceOffer(
    string Retailer,
    decimal? Price,
    string Currency,
    string? Url,
    string Status,
    DateTimeOffset? CheckedAt,
    IReadOnlyList<CompetitorPricePromotion>? Promotions = null);

public sealed record CompetitorPricePromotion(
    decimal Price,
    decimal? RegularPrice,
    DateTimeOffset? StartsAt,
    DateTimeOffset? EndsAt,
    string State,
    string? Title,
    string? Url);
