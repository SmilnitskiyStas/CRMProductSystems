using System.ComponentModel.DataAnnotations;

namespace ShelfGuard.Application.Features.CompetitorPrices;

public sealed class SaveCompetitorPreferencesRequest
{
    public Guid? LocationId { get; init; }

    [MaxLength(120)]
    public string? City { get; init; }

    [Required]
    [MaxLength(32)]
    public required string[] RetailerIds { get; init; }
}

public sealed record CompetitorRetailerDto(string Id, string Name);

public sealed record CompetitorPreferencesDto(
    Guid? LocationId,
    string? City,
    IReadOnlyList<string> RetailerIds,
    IReadOnlyList<CompetitorRetailerDto> Retailers,
    bool HasPreferences,
    bool Inherited,
    bool CanEdit)
{
    public CompetitorPriceFilter? PriceFilter() =>
        HasPreferences ? new(City, RetailerIds.ToHashSet(StringComparer.Ordinal)) : null;
}

public sealed record CompetitorPriceFilter(string? City, IReadOnlySet<string> RetailerIds);

public enum CompetitorPreferenceError
{
    Forbidden,
    LocationNotFound,
    UnknownRetailer,
}
