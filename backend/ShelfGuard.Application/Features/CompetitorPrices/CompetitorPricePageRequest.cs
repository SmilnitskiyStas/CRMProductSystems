using System.ComponentModel.DataAnnotations;

namespace ShelfGuard.Application.Features.CompetitorPrices;

public class CompetitorPricePageRequest
{
    public Guid? LocationId { get; init; }

    [Range(1, int.MaxValue)]
    public int Page { get; init; } = 1;

    [Range(1, 50)]
    public int PageSize { get; init; } = 20;

    [MaxLength(256)]
    public string? Search { get; init; }
}

public sealed class CompetitorPriceSelectionRequest : CompetitorPricePageRequest
{
    [Required]
    [MaxLength(1000)]
    public required Guid[] ItemIds { get; init; }
}
