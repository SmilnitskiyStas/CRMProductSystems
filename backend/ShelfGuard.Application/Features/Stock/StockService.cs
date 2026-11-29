using ShelfGuard.Application.Common;
using ShelfGuard.Application.Features.Pricing;
using ShelfGuard.Application.Features.Promotions;
using ShelfGuard.Application.Features.Stock.Dtos;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Application.Features.Stock;

public sealed class StockService : IStockService
{
    private readonly IStockRepository _repo;
    private readonly StoreRetailPrices? _storePrices;
    private readonly IPromotionRuleRepository? _promotions;
    private readonly IDiscountRepository? _discounts;

    public StockService(IStockRepository repo, StoreRetailPrices? storePrices = null,
        IPromotionRuleRepository? promotions = null, IDiscountRepository? discounts = null)
    {
        _repo = repo;
        _storePrices = storePrices;
        _promotions = promotions;
        _discounts = discounts;
    }

    public async Task<List<ProductStockDto>> GetAllAsync(
        Guid? storeId, string? status, Guid? zoneId, Guid? productId,
        CancellationToken ct = default)
    {
        var batches = await _repo.GetAllAsync(storeId, status, zoneId, productId, ct);
        return batches.Select(ToDto).ToList();
    }

    public async Task<PagedResult<ProductStockDto>> GetPagedAsync(
        Guid[]? storeIds, string? status, Guid? zoneId, Guid? productId,
        string? search, string? sortBy, bool? sortDescending,
        int page, int pageSize,
        Guid? categoryId = null, decimal? minQuantity = null, decimal? maxQuantity = null,
        CancellationToken ct = default)
    {
        var (batches, total) = await _repo.GetPagedAsync(
            storeIds, status, zoneId, productId, search, sortBy, sortDescending, page, pageSize,
            categoryId, minQuantity, maxQuantity, ct);
        return new PagedResult<ProductStockDto>
        {
            Items = await WithStorePricesAsync(batches, ct),
            TotalCount = total,
            Page = page,
            PageSize = pageSize,
        };
    }

    public async Task<ProductStockDto?> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var batch = await _repo.GetByIdAsync(id, ct);
        return batch is null ? null : (await WithStorePricesAsync([batch], ct))[0];
    }

    private async Task<List<ProductStockDto>> WithStorePricesAsync(List<ProductStock> batches, CancellationToken ct)
    {
        if (_storePrices is null)
            return batches.Select(batch => ToDto(batch) with { StoreRetailPrice = batch.Product?.PriceRetail }).ToList();

        var at = DateTime.UtcNow;
        var prices = new Dictionary<(Guid TenantId, Guid StoreId), IReadOnlyDictionary<Guid, decimal?>>();
        var discounted = new Dictionary<(Guid TenantId, Guid StoreId, Guid ProductId), decimal>();
        var byTenant = new Dictionary<Guid, IReadOnlyList<PromotionRuleInput>>();
        foreach (var store in batches.GroupBy(batch => (batch.TenantId, batch.StoreId)))
        {
            var products = store.Select(batch => batch.Product).OfType<Item>().DistinctBy(item => item.Id).ToArray();
            var (tenantId, storeId) = store.Key;
            var retail = await _storePrices.ReadAsync(tenantId, storeId, at, products, ct);
            prices[store.Key] = retail;
            if (!byTenant.TryGetValue(tenantId, out var rules))
            {
                rules = _promotions is null ? [] : PromotionRuleLoader.ToInputs(await _promotions.GetPublishedAsync(tenantId, ct));
                byTenant[tenantId] = rules;
            }
            var context = new PromotionContext(storeId, new DateTimeOffset(at), StoreTimeZone: store.First().Store?.TimeZone);
            var applicable = rules.Where(rule => PromotionEngine.IsValid(rule.Definition) &&
                rule.Definition.Audience.Kind == PromotionAudienceKinds.All &&
                rule.Definition.Type != PromotionRuleTypes.BuyNGetM &&
                PromotionEngine.IsInScope(rule.Definition, context)).ToArray();
            var automatic = _discounts is null ? [] : (await _discounts.GetAllAsync(tenantId, storeId, "active", ct))
                .Where(discount => discount.AutoApplied && discount.ValidFrom <= at &&
                    (discount.ValidUntil == null || discount.ValidUntil > at) && retail.ContainsKey(discount.ProductId))
                .OrderByDescending(discount => discount.DiscountPercent).ToArray();
            var critical = automatic.Length == 0 ? [] : (await _repo.GetActionRequiredAsync(storeId, ct))
                .Where(batch => batch.TenantId == tenantId && batch.Status == "critical" && batch.Quantity > 0)
                .Select(batch => batch.ProductId).ToHashSet();
            var stockDiscounts = automatic.Where(discount => critical.Contains(discount.ProductId))
                .DistinctBy(discount => discount.ProductId).ToDictionary(discount => discount.ProductId);
            if (applicable.Length == 0 && stockDiscounts.Count == 0) continue;
            foreach (var product in products)
            {
                if (!retail.TryGetValue(product.Id, out var value) || value is not > 0m) continue;
                var regular = value.Value;
                var basePrice = Math.Clamp(stockDiscounts.GetValueOrDefault(product.Id)?.PriceDiscounted ?? regular, 0m, regular);
                var result = PromotionEngine.Evaluate(
                    [new(product.Id, product.CategoryId, basePrice, 1m, basePrice < regular, regular)], applicable, context);
                var price = result.Lines[0].Segments[0].UnitPrice;
                if (price < regular) discounted[(tenantId, storeId, product.Id)] = price;
            }
        }

        return batches.Select(batch => ToDto(batch) with
        {
            StoreRetailPrice = prices[(batch.TenantId, batch.StoreId)].GetValueOrDefault(batch.ProductId),
            StoreDiscountedPrice = discounted.TryGetValue((batch.TenantId, batch.StoreId, batch.ProductId), out var price)
                ? price : null,
        }).ToList();
    }

    public async Task<List<ProductStockDto>> GetExpiringAsync(Guid? storeId, int days, CancellationToken ct = default)
    {
        var batches = await _repo.GetExpiringAsync(storeId, days, ct);
        return batches.Select(ToDto).ToList();
    }

    public async Task<List<ProductStockDto>> GetExpiredAsync(Guid? storeId, CancellationToken ct = default)
    {
        var batches = await _repo.GetExpiredAsync(storeId, ct);
        return batches.Select(ToDto).ToList();
    }

    public async Task<List<ProductStockDto>> GetNeedsCheckAsync(Guid? storeId, CancellationToken ct = default)
    {
        var batches = await _repo.GetNeedsCheckAsync(storeId, ct);
        return batches.Select(ToDto).ToList();
    }

    public async Task<StockSummaryDto> GetSummaryAsync(Guid[]? storeIds, CancellationToken ct = default)
    {
        var counts = await _repo.GetStatusCountsAsync(storeIds, ct);
        counts.TryGetValue("safe", out var safe);
        counts.TryGetValue("warning", out var warning);
        counts.TryGetValue("critical", out var critical);
        counts.TryGetValue("expired", out var expired);
        counts.TryGetValue("needs_verification", out var needsVerification);
        return new StockSummaryDto(safe, warning, critical, expired, needsVerification,
            safe + warning + critical + expired + needsVerification);
    }

    public async Task<List<ZoneSummaryDto>> GetZonesSummaryAsync(Guid[]? storeIds, CancellationToken ct = default)
    {
        var rows = await _repo.GetStockByZoneRawAsync(storeIds, ct);
        return rows
            .GroupBy(r => new { r.ZoneId, r.ZoneName, r.ZoneType })
            .Select(g => new ZoneSummaryDto(
                g.Key.ZoneId ?? Guid.Empty,
                g.Key.ZoneName,
                g.Key.ZoneType,
                g.Count(r => r.Status == "safe"),
                g.Count(r => r.Status == "warning"),
                g.Count(r => r.Status == "critical"),
                g.Count(r => r.Status == "expired")
            ))
            .OrderByDescending(z => z.Critical)
            .ThenByDescending(z => z.Warning)
            .ToList();
    }

    public async Task<List<SuggestionDto>> GetSuggestionsAsync(Guid? storeId, CancellationToken ct = default)
    {
        var batches = await _repo.GetActionRequiredAsync(storeId, ct);
        var productionStores = await _repo.GetProductionStoresAsync(ct);

        // Bulk-load deficit stocks for every distinct product in one query instead of
        // one GetDeficitStocksAsync round-trip per batch (N+1 — batches.Count queries).
        var productIds = batches.Select(b => b.ProductId).Distinct().ToList();
        var deficitsByProduct = await _repo.GetDeficitStocksBulkAsync(productIds, ct);

        var suggestions = new List<SuggestionDto>();

        foreach (var batch in batches)
        {
            var actions = BuildActions(batch, productionStores, deficitsByProduct);
            suggestions.Add(ToSuggestionDto(batch, actions));
        }

        return suggestions;
    }

    public async Task<(ProductStockDto? Stock, string? Error)> CreateAsync(
        Guid tenantId, Guid performedBy, CreateStockRequest request, CancellationToken ct = default)
    {
        if (request.Quantity <= 0)
            return (null, "Quantity must be greater than 0.");

        if (request.ExpiryDate <= DateOnly.FromDateTime(DateTime.UtcNow))
            return (null, "Expiry date must be in the future.");

        var status = StockStatus.Compute(request.Quantity, request.ExpiryDate, DateTime.UtcNow);

        var stock = new ProductStock
        {
            TenantId = tenantId,
            ProductId = request.ProductId,
            StoreId = request.StoreId,
            ZoneId = request.ZoneId,
            ShelfNumber = request.ShelfNumber,
            BatchNumber = request.BatchNumber,
            Quantity = request.Quantity,
            QuantityInitial = request.Quantity,
            ExpiryDate = request.ExpiryDate,
            Status = status,
            SourceType = request.SourceType ?? "receipt",
            SourceId = request.SourceId,
            AddedBy = performedBy,
        };

        await _repo.AddAsync(stock, ct);

        var movement = new StockMovement
        {
            TenantId = tenantId,
            MovementType = "receipt",
            ProductStockId = stock.Id,
            ProductId = stock.ProductId,
            ToStoreId = stock.StoreId,
            ToZoneId = stock.ZoneId,
            Quantity = stock.Quantity,
            QuantityBefore = 0,
            QuantityAfter = stock.Quantity,
            PerformedBy = performedBy,
        };

        await _repo.AddMovementAsync(movement, ct);
        await _repo.SaveChangesAsync(ct);

        var saved = await _repo.GetByIdAsync(stock.Id, ct);
        return (saved is null ? null : ToDto(saved), null);
    }

    public async Task<(ProductStockDto? Stock, string? Error)> UpdateAsync(
        Guid id, Guid performedBy, UpdateStockRequest request, CancellationToken ct = default)
    {
        var stock = await _repo.GetByIdAsync(id, ct);
        if (stock is null)
            return (null, "Stock batch not found.");

        if (request.Quantity < 0)
            return (null, "Quantity cannot be negative.");

        if (decimal.Round(request.Quantity, 2) != request.Quantity)
            return (null, "Quantity must have at most 2 decimal places.");

        var before = stock.Quantity;
        var previousZoneId = stock.ZoneId;
        var delta = request.Quantity - before;
        stock.ZoneId = request.ZoneId;
        stock.ShelfNumber = request.ShelfNumber;
        stock.BatchNumber = request.BatchNumber;
        stock.Quantity = request.Quantity;
        stock.Status = StockStatus.Recalculate(stock);

        _repo.Update(stock);
        if (delta != 0)
        {
            await _repo.AddMovementAsync(new StockMovement
            {
                TenantId = stock.TenantId,
                MovementType = "adjustment",
                ProductStockId = stock.Id,
                ProductId = stock.ProductId,
                FromStoreId = delta < 0 ? stock.StoreId : null,
                ToStoreId = delta > 0 ? stock.StoreId : null,
                FromZoneId = delta < 0 ? previousZoneId : null,
                ToZoneId = delta > 0 ? stock.ZoneId : null,
                Quantity = Math.Abs(delta),
                QuantityBefore = before,
                QuantityAfter = stock.Quantity,
                ReferenceId = stock.Id,
                ReferenceType = "stock_adjustment",
                PerformedBy = performedBy,
            }, ct);
        }
        await _repo.SaveChangesAsync(ct);

        return (ToDto(stock), null);
    }

    public async Task<(ProductStockDto? Stock, string? Error)> VerifyAsync(
        Guid id, Guid performedBy, CancellationToken ct = default)
    {
        var stock = await _repo.GetByIdAsync(id, ct);
        if (stock is null)
            return (null, "Stock batch not found.");

        stock.LastCheckedAt = DateTime.UtcNow;
        stock.Status = StockStatus.Recalculate(stock);

        _repo.Update(stock);
        await _repo.SaveChangesAsync(ct);

        return (ToDto(stock), null);
    }

    public async Task<FefoConsumeResult> FefoConsumeAsync(
        Guid tenantId, Guid performedBy, FefoConsumeRequest request, CancellationToken ct = default)
    {
        if (request.Quantity <= 0)
            return new FefoConsumeResult(false, 0, 0, [], "Quantity must be greater than 0.");

        // FEFO: batches ordered by expiry_date ASC (nearest first)
        var batches = await _repo.GetFefoOrderedAsync(request.ProductId, request.StoreId, ct);

        if (batches.Count == 0)
            return new FefoConsumeResult(false, 0, request.Quantity, [], "No stock available for this product in the specified store.");

        var remaining = request.Quantity;
        var consumed = new List<BatchConsumed>();

        foreach (var batch in batches)
        {
            if (remaining <= 0) break;

            var take = Math.Min(batch.Quantity, remaining);
            var before = batch.Quantity;

            batch.Quantity -= take;
            batch.Status = StockStatus.Recalculate(batch);
            remaining -= take;

            var movement = new StockMovement
            {
                TenantId = tenantId,
                MovementType = "write_off",
                ProductStockId = batch.Id,
                ProductId = batch.ProductId,
                FromStoreId = batch.StoreId,
                FromZoneId = batch.ZoneId,
                Quantity = take,
                QuantityBefore = before,
                QuantityAfter = batch.Quantity,
                PerformedBy = performedBy,
                Notes = request.Notes,
            };

            _repo.Update(batch);
            await _repo.AddMovementAsync(movement, ct);

            consumed.Add(new BatchConsumed(batch.Id, batch.BatchNumber, batch.ExpiryDate, take));
        }

        await _repo.SaveChangesAsync(ct);

        var totalConsumed = request.Quantity - remaining;
        return new FefoConsumeResult(
            Success: remaining == 0,
            QuantityConsumed: totalConsumed,
            QuantityShortfall: remaining,
            BatchesConsumed: consumed,
            Error: remaining > 0 ? $"Insufficient stock. Short by {remaining}." : null
        );
    }

    // ── suggestions ────────────────────────────────────────────────────────

    private static List<StockAction> BuildActions(
        ProductStock batch, List<Location> productionStores,
        Dictionary<Guid, List<ProductStock>> deficitsByProduct)
    {
        var actions = new List<StockAction>();

        // 1. Transfer to store with deficit (nearest-expiry deficit batch in a *different* store)
        var firstDeficit = deficitsByProduct.TryGetValue(batch.ProductId, out var deficits)
            ? deficits.FirstOrDefault(d => d.StoreId != batch.StoreId)
            : null;
        if (firstDeficit?.Store is not null)
        {
            actions.Add(new StockAction(
                "transfer",
                $"Перемістити в {firstDeficit.Store.Name}",
                firstDeficit.Store.Name,
                firstDeficit.StoreId
            ));
        }

        // 2. Transfer to production/culinary in same network
        var productionStore = productionStores.FirstOrDefault();
        if (productionStore is not null && productionStore.Id != batch.StoreId)
        {
            actions.Add(new StockAction(
                "production",
                $"Передати в {productionStore.Name}",
                productionStore.Name,
                productionStore.Id
            ));
        }

        // 3. Discount if quantity > min_stock * 1.5
        var minStock = batch.Product?.MinStock ?? 0;
        if (minStock > 0 && batch.Quantity > minStock * 1.5m)
        {
            var daysLeft = StockStatus.DaysLeft(batch.ExpiryDate);
            var discountPct = daysLeft <= 3 ? 50 : daysLeft <= 6 ? 30 : 20;
            actions.Add(new StockAction(
                "discount",
                $"Встановити знижку {discountPct}%",
                null, null
            ));
        }

        // 4. Return to supplier if return_policy exists
        if (batch.Product?.DefaultSupplier?.ReturnPolicy == true)
        {
            actions.Add(new StockAction(
                "return",
                "Повернути постачальнику",
                null, null
            ));
        }

        // 5. Write-off as fallback
        if (actions.Count == 0)
        {
            actions.Add(new StockAction("write_off", "Списати", null, null));
        }

        return actions;
    }

    // ── mapping ────────────────────────────────────────────────────────────

    private static ProductStockDto ToDto(ProductStock s) => new(
        s.Id,
        s.ProductId,
        s.Product?.Name ?? string.Empty,
        s.Product?.Barcodes.Count > 0 ? s.Product.Barcodes[0] : null,
        s.StoreId,
        s.Store?.Name ?? string.Empty,
        s.ZoneId,
        s.Zone?.Name,
        s.ShelfNumber,
        s.BatchNumber,
        s.Quantity,
        s.QuantityInitial,
        s.ExpiryDate,
        StockStatus.DaysLeft(s.ExpiryDate),
        StockStatus.Recalculate(s),
        s.SourceType,
        s.AddedAt,
        s.LastCheckedAt,
        s.Product?.PricePurchase,
        s.Product?.PriceRetail,
        s.Product?.DefaultReimbursementType,
        s.Product?.DefaultReimbursementValue,
        StoreTimeZone: s.Store?.TimeZone
    );

    private static SuggestionDto ToSuggestionDto(ProductStock s, List<StockAction> actions) => new(
        s.Id,
        s.ProductId,
        s.Product?.Name ?? string.Empty,
        s.StoreId,
        s.Store?.Name ?? string.Empty,
        s.BatchNumber,
        s.ExpiryDate,
        StockStatus.DaysLeft(s.ExpiryDate),
        s.Quantity,
        StockStatus.Recalculate(s),
        actions
    );
}
