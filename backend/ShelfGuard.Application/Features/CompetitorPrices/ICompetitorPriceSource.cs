namespace ShelfGuard.Application.Features.CompetitorPrices;

public interface ICompetitorPriceSource
{
    Task<IReadOnlyList<CompetitorPriceOffer>> GetOffersAsync(
        IReadOnlyList<string> barcodes,
        CancellationToken cancellationToken,
        CompetitorPriceFilter? filter = null);
}
