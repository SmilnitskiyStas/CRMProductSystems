using ShelfGuard.Application.Features.Analytics.Dtos;

namespace ShelfGuard.Application.Features.Analytics;

public interface IAnalyticsService
{
    // TASK-610: storeIds is a repeated query param on the Analytics-page methods below
    // (expiry-summary, write-offs, by-zone, by-category(/products), losses(/by-product, /trend))
    // — omitted or empty means "all stores". POS/product-drilldown methods stay singular
    // Guid? storeId (unchanged HTTP contracts).
    Task<ExpirySummaryDto> GetExpirySummaryAsync(Guid? tenantId, Guid[]? storeIds, bool network, CancellationToken ct = default);
    Task<WriteOffAnalyticsDto> GetWriteOffAnalyticsAsync(Guid? tenantId, Guid[]? storeIds, DateOnly? from, DateOnly? to, CancellationToken ct = default);
    Task<MovementAnalyticsDto> GetMovementAnalyticsAsync(Guid? tenantId, Guid? storeId, string? type, DateOnly? from, DateOnly? to, CancellationToken ct = default);
    Task<IReadOnlyList<ZoneAnalyticsDto>> GetByZoneAsync(Guid? tenantId, Guid[]? storeIds, CancellationToken ct = default);
    Task<IReadOnlyList<CategoryAnalyticsDto>> GetByCategoryAsync(Guid? tenantId, Guid[]? storeIds, CancellationToken ct = default);
    Task<LossesDto> GetLossesAsync(Guid? tenantId, Guid[]? storeIds, DateOnly? from, DateOnly? to, CancellationToken ct = default);

    // ── TASK-481: category/losses product drill-down ────────────────────────
    Task<CategoryProductBreakdownDto> GetCategoryProductBreakdownAsync(Guid? tenantId, Guid[]? storeIds, Guid? categoryId, DateOnly from, DateOnly to, bool includeMargin, CancellationToken ct = default);
    Task<LossesByProductDto> GetLossesByProductAsync(Guid? tenantId, Guid[]? storeIds, string? reason, DateOnly from, DateOnly to, CancellationToken ct = default);

    // ── TASK-489: losses/write-offs trend over time ──────────────────────────
    Task<LossesTrendDto> GetLossesTrendAsync(Guid? tenantId, Guid[]? storeIds, DateOnly from, DateOnly to, string groupBy, CancellationToken ct = default);

    // POS analytics
    Task<IReadOnlyList<PosCustomerCoverageRowDto>> GetPosCustomerCoverageAsync(Guid? tenantId, Guid[]? storeIds, DateOnly from, DateOnly to, CancellationToken ct = default);
    Task<IReadOnlyList<PosLoyaltySalesRowDto>> GetPosLoyaltySalesAsync(Guid? tenantId, Guid[]? storeIds, DateOnly from, DateOnly to, CancellationToken ct = default);
    Task<PosAnalyticsSummaryDto> GetPosSummaryAsync(Guid? tenantId, Guid? storeId, DateOnly from, DateOnly to, CancellationToken ct = default);
    Task<PosRevenueTrendDto> GetPosRevenueTrendAsync(Guid? tenantId, Guid? storeId, DateOnly from, DateOnly to, string groupBy, CancellationToken ct = default);
    Task<PosTopProductsDto> GetPosTopProductsAsync(Guid? tenantId, Guid? storeId, DateOnly from, DateOnly to, int limit, CancellationToken ct = default);
    Task<PosCashierStatsDto> GetPosCashierStatsAsync(Guid? tenantId, Guid? storeId, DateOnly from, DateOnly to, CancellationToken ct = default);

    // On-demand per-store detail: cashiers' sales, shift hours, profit (cost only when includeCost).
    Task<PosStoreDetailDto> GetPosStoreDetailAsync(Guid? tenantId, Guid storeId, DateOnly from, DateOnly to, bool includeCost, CancellationToken ct = default);

    // ── TASK-482: single-product sales trend ─────────────────────────────────
    // Null return means productId did not resolve to a real Item in the caller's tenant scope
    // (controller 404s), mirroring IItemService.GetByIdAsync's nullable-DTO convention.
    Task<ProductSalesTrendDto?> GetProductSalesTrendAsync(Guid? tenantId, Guid? storeId, Guid productId, DateOnly from, DateOnly to, string groupBy, bool includeMargin, CancellationToken ct = default);

    // ── TASK-590: single-product sales trend vs. baseline comparison (Events calendar) ───────
    // Same null convention as GetProductSalesTrendAsync above (product not found in tenant scope).
    Task<ProductSalesTrendComparisonDto?> GetProductSalesTrendComparisonAsync(Guid? tenantId, Guid? storeId, Guid productId, DateOnly from, DateOnly to, string groupBy, bool includeMargin, DateOnly compareFrom, DateOnly compareTo, CancellationToken ct = default);

    // ── TASK-490: worst-performing products / dead stock ─────────────────────
    Task<WorstProductsDto> GetWorstProductsAsync(Guid? tenantId, Guid? storeId, DateOnly from, DateOnly to, int limit, CancellationToken ct = default);

    // ── TASK-336: period comparison ─────────────────────────────────────────

    /// <summary>
    /// Dashboard week-over-week KPI: sales count, revenue, write-off loss (last 7 days vs prior
    /// 7 days). TASK-608: storeIds is a repeated query param (`?storeIds=guid1&amp;storeIds=guid2`)
    /// — omitted or empty means "all stores".
    /// </summary>
    Task<WeeklyKpiDto> GetWeeklyKpiAsync(Guid? tenantId, Guid[]? storeIds, CancellationToken ct = default);

    /// <summary>
    /// Live current expiry-summary counts vs. a persisted snapshot from `compareWeeksAgo` weeks back.
    /// Previous is null if no snapshot exists for that date (e.g. within 7 days of deploy).
    /// TASK-608: storeIds is a repeated query param — omitted or empty means "all stores".
    /// </summary>
    Task<ExpirySummaryComparisonDto> GetExpirySummaryComparisonAsync(Guid? tenantId, Guid[]? storeIds, int compareWeeksAgo, CancellationToken ct = default);

    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores".
    Task<WriteOffsComparisonDto> GetWriteOffAnalyticsComparisonAsync(Guid? tenantId, Guid[]? storeIds, DateOnly from, DateOnly to, DateOnly compareFrom, DateOnly compareTo, CancellationToken ct = default);
    Task<LossesComparisonDto> GetLossesComparisonAsync(Guid? tenantId, Guid[]? storeIds, DateOnly from, DateOnly to, DateOnly compareFrom, DateOnly compareTo, CancellationToken ct = default);
    Task<PosSummaryComparisonDto> GetPosSummaryComparisonAsync(Guid? tenantId, Guid? storeId, DateOnly from, DateOnly to, DateOnly compareFrom, DateOnly compareTo, CancellationToken ct = default);
    Task<PosRevenueTrendComparisonDto> GetPosRevenueTrendComparisonAsync(Guid? tenantId, Guid? storeId, DateOnly from, DateOnly to, string groupBy, DateOnly compareFrom, DateOnly compareTo, CancellationToken ct = default);
}
