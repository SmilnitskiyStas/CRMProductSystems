using ShelfGuard.Application.Common;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Application.Features.CompetitorPrices;

public sealed class CompetitorPriceService(IItemRepository items, ICompetitorPriceSource source)
{
    private const int ConcurrentItemChecks = 4;

    public async Task<CompetitorPriceComparisonDto?> GetAsync(
        Guid tenantId,
        Guid itemId,
        CancellationToken cancellationToken,
        CompetitorPriceFilter? filter = null)
    {
        var item = await items.GetByIdAsync(itemId, cancellationToken);
        if (item is null || item.TenantId != tenantId)
            return null;

        return await CompareAsync(item, cancellationToken, filter);
    }

    public async Task<PagedResult<CompetitorPriceComparisonDto>> GetPageAsync(
        Guid tenantId,
        CompetitorPricePageRequest request,
        IReadOnlyList<Guid>? selectedIds,
        CancellationToken cancellationToken,
        CompetitorPriceFilter? filter = null)
    {
        var (page, total) = selectedIds is { Count: 0 }
            ? (new List<Item>(), 0)
            : await items.GetCompetitorPricePageAsync(
                tenantId, request.Search?.Trim(), selectedIds?.Distinct().ToArray(),
                request.Page, request.PageSize, cancellationToken);

        var comparisons = new CompetitorPriceComparisonDto[page.Count];
        await Parallel.ForAsync(0, page.Count, new ParallelOptions
        {
            MaxDegreeOfParallelism = ConcurrentItemChecks,
            CancellationToken = cancellationToken,
        }, async (index, token) =>
        {
            comparisons[index] = await CompareAsync(page[index], token, filter);
        });

        return new PagedResult<CompetitorPriceComparisonDto>
        {
            Items = [..comparisons],
            TotalCount = total,
            Page = request.Page,
            PageSize = request.PageSize,
        };
    }

    private async Task<CompetitorPriceComparisonDto> CompareAsync(
        Item item, CancellationToken cancellationToken, CompetitorPriceFilter? filter)
    {
        IReadOnlyList<CompetitorPriceOffer> offers = item.Barcodes.Count == 0 || filter is { RetailerIds.Count: 0 }
            ? []
            : await source.GetOffersAsync(item.Barcodes, cancellationToken, filter);

        return new CompetitorPriceComparisonDto(
            item.Id, item.Name, item.Barcodes, item.PriceRetail, "UAH", offers);
    }
}
