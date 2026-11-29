using ShelfGuard.Domain.Entities;

namespace ShelfGuard.Application.Features.Pricing;

public sealed class StoreRetailPrices(IPosBasePriceResolver resolver, IPosOfflinePricingGate? offlineGate = null)
{
    public async Task<IReadOnlyDictionary<Guid, decimal?>> ReadAsync(Guid tenantId, Guid storeId,
        DateTime at, IEnumerable<Item> items, CancellationToken ct)
    {
        var products = items.Where(item => item.TenantId == tenantId && item.IsActive).DistinctBy(item => item.Id).ToArray();
        if (!resolver.IsEnabled(tenantId, storeId) && offlineGate?.Allows(tenantId, storeId) != true)
            return products.ToDictionary(item => item.Id, item => item.PriceRetail);

        var prices = new Dictionary<Guid, decimal?>();
        foreach (var group in products.Chunk(100))
        {
            try
            {
                var inputs = group.Select(item => new PosBasePriceItem(item.Id, item.Unit, item.PriceRetail, item.VatRate)).ToArray();
                var decisions = await resolver.ResolveAvailableAsync(tenantId, storeId, at, inputs, ct);
                foreach (var decision in decisions.Values)
                    prices[decision.ItemId] = decision.Price;
            }
            catch (PosPricingAuthorityException)
            {
                // Leave unresolved prices blank when the authoritative store price is unavailable.
            }
        }
        return prices;
    }
}
