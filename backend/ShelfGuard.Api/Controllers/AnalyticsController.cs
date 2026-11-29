using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ShelfGuard.Application.Features.Analytics;
using ShelfGuard.Application.Features.Analytics.Dtos;
using ShelfGuard.Application.Features.Analytics.PromoNoSales;
using ShelfGuard.Infrastructure.Authorization;
using System.Security.Claims;

namespace ShelfGuard.Api.Controllers;

// The dashboard KPI and expiry comparison keep their original policy. Report actions use
// the current role template and each report's own module and direction.
[ApiController]
[Route("api/analytics")]
[Authorize]
public sealed class AnalyticsController : ControllerBase
{
    private readonly IAnalyticsService _analytics;
    private readonly IPromoNoSalesService _promoNoSales;

    public AnalyticsController(IAnalyticsService analytics, IPromoNoSalesService promoNoSales)
    {
        _analytics = analytics;
        _promoNoSales = promoNoSales;
    }

    // TASK-610: storeIds is a repeated query param (`?storeIds=guid1&storeIds=guid2`) — omitted
    // or empty means "all stores" (same convention as TASK-608's other multi-store endpoints).
    [HttpGet("expiry-summary")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(ExpirySummaryDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetExpirySummary(
        [FromQuery] Guid[]? storeIds,
        [FromQuery] bool network = false,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var result = await _analytics.GetExpirySummaryAsync(tenantId, storeIds, network, ct);
        return Ok(result);
    }

    // TASK-336: current live Safe/Warning/Critical/Expired vs. a persisted snapshot
    // from `compareWeeksAgo` weeks back (dashboard status cards).
    // TASK-608: storeIds is a repeated query param (`?storeIds=guid1&storeIds=guid2`) —
    // omitted or empty means "all stores" (same convention as MarketingAnalyticsController).
    [HttpGet("expiry-summary/compare")]
    [Authorize(Policy = AppPolicies.AnalyticsViewOrCapability)]
    [ProducesResponseType(typeof(ExpirySummaryComparisonDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetExpirySummaryComparison(
        [FromQuery] Guid[]? storeIds,
        [FromQuery] int compareWeeksAgo = 1,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        if (compareWeeksAgo < 1) compareWeeksAgo = 1;

        var result = await _analytics.GetExpirySummaryComparisonAsync(tenantId, storeIds, compareWeeksAgo, ct);
        return Ok(result);
    }

    // TASK-336: dashboard week-over-week KPI (sales count / revenue / write-off loss).
    // TASK-608: storeIds is a repeated query param — omitted or empty means "all stores".
    [HttpGet("dashboard/weekly-kpi")]
    [Authorize(Policy = AppPolicies.AnalyticsViewOrCapability)]
    [ProducesResponseType(typeof(WeeklyKpiDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetWeeklyKpi(
        [FromQuery] Guid[]? storeIds,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var result = await _analytics.GetWeeklyKpiAsync(tenantId, storeIds, ct);
        return Ok(result);
    }

    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores".
    [HttpGet("write-offs")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(WriteOffAnalyticsDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(WriteOffsComparisonDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetWriteOffAnalytics(
        [FromQuery] Guid[]? storeIds,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] bool compare = false,
        [FromQuery] DateOnly? compareFrom = null,
        [FromQuery] DateOnly? compareTo = null,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        // Backward-compatible: unwrapped shape unless comparison is explicitly requested.
        if (!compare)
        {
            var result = await _analytics.GetWriteOffAnalyticsAsync(tenantId, storeIds, from, to, ct);
            return Ok(result);
        }

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var (cFrom, cTo) = ResolveCompareRange(resolvedFrom, resolvedTo, compareFrom, compareTo);
        var comparison = await _analytics.GetWriteOffAnalyticsComparisonAsync(tenantId, storeIds, resolvedFrom, resolvedTo, cFrom, cTo, ct);
        return Ok(comparison);
    }

    [HttpGet("movements")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(MovementAnalyticsDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetMovementAnalytics(
        [FromQuery] string? type,
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var result = await _analytics.GetMovementAnalyticsAsync(tenantId, store_id, type, from, to, ct);
        return Ok(result);
    }

    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores".
    [HttpGet("by-zone")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(IReadOnlyList<ZoneAnalyticsDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetByZone(
        [FromQuery] Guid[]? storeIds,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var result = await _analytics.GetByZoneAsync(tenantId, storeIds, ct);
        return Ok(result);
    }

    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores".
    [HttpGet("by-category")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(IReadOnlyList<CategoryAnalyticsDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetByCategory(
        [FromQuery] Guid[]? storeIds,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var result = await _analytics.GetByCategoryAsync(tenantId, storeIds, ct);
        return Ok(result);
    }

    // TASK-481: category drill-down — products within one category (or the "uncategorized"
    // bucket when category_id is omitted), stock rollup + sales rollup + margin (ADR-027).
    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores". The
    // DaysOfStockRemaining field on each row stays populated only when exactly one store is
    // selected (see AnalyticsRepository.GetCategoryProductBreakdownAsync) — a multi-store rollup
    // has no single meaningful ADU to divide by.
    [HttpGet("by-category/products")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(CategoryProductBreakdownDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetByCategoryProducts(
        [FromQuery] Guid? category_id,
        [FromQuery] Guid[]? storeIds,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var includeMargin = AnalyticsAuthorization.CanViewMargin(User);

        var result = await _analytics.GetCategoryProductBreakdownAsync(
            tenantId, storeIds, category_id, resolvedFrom, resolvedTo, includeMargin, ct);
        return Ok(result);
    }

    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores".
    [HttpGet("losses")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(LossesDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(LossesComparisonDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetLosses(
        [FromQuery] Guid[]? storeIds,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] bool compare = false,
        [FromQuery] DateOnly? compareFrom = null,
        [FromQuery] DateOnly? compareTo = null,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        if (!compare)
        {
            var result = await _analytics.GetLossesAsync(tenantId, storeIds, from, to, ct);
            return Ok(result);
        }

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var (cFrom, cTo) = ResolveCompareRange(resolvedFrom, resolvedTo, compareFrom, compareTo);
        var comparison = await _analytics.GetLossesComparisonAsync(tenantId, storeIds, resolvedFrom, resolvedTo, cFrom, cTo, ct);
        return Ok(comparison);
    }

    // TASK-481: losses drill-down by product — a single endpoint serves both the by-store and
    // by-reason drill-downs via independent optional AND-filters. No margin gate: LossAmount is
    // already shown in aggregate to every store_manager+ caller today (ADR-027 §1).
    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores".
    [HttpGet("losses/by-product")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(LossesByProductDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetLossesByProduct(
        [FromQuery] Guid[]? storeIds,
        [FromQuery] string? reason,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);

        var result = await _analytics.GetLossesByProductAsync(tenantId, storeIds, reason, resolvedFrom, resolvedTo, ct);
        return Ok(result);
    }

    // TASK-489: losses/write-offs trend over time — mirrors pos/revenue-trend's shape (same
    // store_id/from/to/group_by params and day|week values). No compare-mode variant (not asked
    // for in this follow-up batch). No margin gate: same reasoning as losses/by-product above —
    // LossAmount is already shown in aggregate to every store_manager+ caller today (ADR-027 §1).
    // TASK-610: storeIds is a repeated query param — omitted or empty means "all stores".
    [HttpGet("losses/trend")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Inventory)]
    [ProducesResponseType(typeof(LossesTrendDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetLossesTrend(
        [FromQuery] Guid[]? storeIds,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] string group_by = "day",
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);

        var result = await _analytics.GetLossesTrendAsync(tenantId, storeIds, resolvedFrom, resolvedTo, group_by, ct);
        return Ok(result);
    }

    // ── POS analytics ─────────────────────────────────────────────────────

    [HttpGet("pos/customer-coverage")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(IReadOnlyList<PosCustomerCoverageRowDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPosCustomerCoverage(
        [FromServices] TenantAnalyticsAccess access, [FromQuery] Guid? store_id,
        [FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();
        if (from == default || to == DateOnly.MaxValue || to < from)
            return BadRequest(new { error = "Select a valid date range." });

        var stores = await GetPosReportStoresAsync(access, store_id, ct);
        return Ok(await _analytics.GetPosCustomerCoverageAsync(tenantId, stores, from, to, ct));
    }

    [HttpGet("pos/loyalty-sales")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(IReadOnlyList<PosLoyaltySalesRowDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPosLoyaltySales(
        [FromServices] TenantAnalyticsAccess access, [FromQuery] Guid? store_id,
        [FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();
        if (from == default || to == DateOnly.MaxValue || to < from)
            return BadRequest(new { error = "Select a valid date range." });

        var stores = await GetPosReportStoresAsync(access, store_id, ct);
        return Ok(await _analytics.GetPosLoyaltySalesAsync(tenantId, stores, from, to, ct));
    }

    private static async Task<Guid[]?> GetPosReportStoresAsync(TenantAnalyticsAccess access, Guid? storeId, CancellationToken ct)
    {
        var scope = await access.GetScopeAsync(ct);
        return storeId.HasValue
            ? scope is null || scope.CanLocation(storeId.Value) ? [storeId.Value] : []
            : scope is { TenantWide: false } ? scope.LocationIds : null;
    }

    [HttpGet("pos/summary")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(PosAnalyticsSummaryDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(PosSummaryComparisonDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPosSummary(
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] bool compare = false,
        [FromQuery] DateOnly? compareFrom = null,
        [FromQuery] DateOnly? compareTo = null,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);

        if (!compare)
        {
            var result = await _analytics.GetPosSummaryAsync(tenantId, store_id, resolvedFrom, resolvedTo, ct);
            return Ok(result);
        }

        var (cFrom, cTo) = ResolveCompareRange(resolvedFrom, resolvedTo, compareFrom, compareTo);
        var comparison = await _analytics.GetPosSummaryComparisonAsync(tenantId, store_id, resolvedFrom, resolvedTo, cFrom, cTo, ct);
        return Ok(comparison);
    }

    [HttpGet("pos/revenue-trend")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(PosRevenueTrendDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(PosRevenueTrendComparisonDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPosRevenueTrend(
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] string group_by = "day",
        [FromQuery] bool compare = false,
        [FromQuery] DateOnly? compareFrom = null,
        [FromQuery] DateOnly? compareTo = null,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);

        if (!compare)
        {
            var result = await _analytics.GetPosRevenueTrendAsync(tenantId, store_id, resolvedFrom, resolvedTo, group_by, ct);
            return Ok(result);
        }

        var (cFrom, cTo) = ResolveCompareRange(resolvedFrom, resolvedTo, compareFrom, compareTo);
        var comparison = await _analytics.GetPosRevenueTrendComparisonAsync(tenantId, store_id, resolvedFrom, resolvedTo, group_by, cFrom, cTo, ct);
        return Ok(comparison);
    }

    [HttpGet("pos/top-products")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(PosTopProductsDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPosTopProducts(
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] int limit = 10,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        if (limit is < 1 or > 100) limit = 10;

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var result = await _analytics.GetPosTopProductsAsync(tenantId, store_id, resolvedFrom, resolvedTo, limit, ct);
        return Ok(result);
    }

    // TASK-490: dead-stock / worst-performing-products view -- NOT pos/top-products sorted
    // ascending. That query groups PosTransactionItems, so a product with zero sales in the
    // period never appears in the result at all (nothing to group). This starts from the
    // catalog/stock side instead (active items with on-hand stock) and LEFT-JOINs the sales
    // rollup, COALESCEing missing sales to 0 -- see GetWorstProductsAsync's own comments for the
    // query shape. No margin gate: same sensitivity class as pos/top-products above (already
    // ungated for store_manager+).
    [HttpGet("pos/worst-products")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(WorstProductsDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetWorstProducts(
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] int limit = 10,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        if (limit is < 1 or > 100) limit = 10;

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var result = await _analytics.GetWorstProductsAsync(tenantId, store_id, resolvedFrom, resolvedTo, limit, ct);
        return Ok(result);
    }

    // Promo items that do not sell although the store holds stock - the item is probably not on the
    // shelf / misplaced and needs a revision. Tenant-scoped (RLS + store-scope apply to every read).
    [HttpGet("pos/promo-no-sales")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(PromoNoSalesDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPromoNoSales(
        [FromQuery] Guid? store_id,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null) return Forbid();

        return Ok(await _promoNoSales.GetAsync(tenantId.Value, store_id, ct));
    }

    [HttpGet("pos/cashiers")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(PosCashierStatsDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPosCashierStats(
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var result = await _analytics.GetPosCashierStatsAsync(tenantId, store_id, resolvedFrom, resolvedTo, ct);
        return Ok(result);
    }

    // On-demand per-store detail (cashiers' sales, shift hours, profit). store_id is required;
    // cost/profit only for callers who pass AnalyticsAuthorization.CanViewMargin (ADR-027).
    [HttpGet("pos/store-detail")]
    [RequireModule("analytics")]
    [RequireAnalyticsReport(AnalyticsReport.Pos)]
    [ProducesResponseType(typeof(PosStoreDetailDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetPosStoreDetail(
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();
        if (store_id is null) return BadRequest("store_id is required");

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var result = await _analytics.GetPosStoreDetailAsync(
            tenantId, store_id.Value, resolvedFrom, resolvedTo, AnalyticsAuthorization.CanViewMargin(User), ct);
        return Ok(result);
    }

    // TASK-482: single-product sales trend — row-click drill-down from pos/top-products. 404s
    // when productId doesn't resolve to a real Item in the caller's tenant scope (mirrors
    // ItemsController.GetById's nullable-DTO -> NotFound() convention).
    // TASK-590: added an opt-in compare mode (Events calendar — product-vs-baseline sales),
    // same compare/compareFrom/compareTo query params and ResolveCompareRange default (equal-
    // length period immediately preceding `from`) as pos/revenue-trend above. compare=false
    // (the default) is unchanged from TASK-482's original single-window behavior.
    [HttpGet("pos/products/{productId:guid}/trend")]
    [RequireAnalyticsReport(AnalyticsReport.ProductTrend)]
    [ProducesResponseType(typeof(ProductSalesTrendDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProductSalesTrendComparisonDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetProductSalesTrend(
        Guid productId,
        [FromQuery] Guid? store_id,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] string group_by = "day",
        [FromQuery] bool compare = false,
        [FromQuery] DateOnly? compareFrom = null,
        [FromQuery] DateOnly? compareTo = null,
        CancellationToken ct = default)
    {
        var tenantId = ResolveTenantId();
        if (tenantId is null && !IsProvider()) return Forbid();

        var (resolvedFrom, resolvedTo) = ResolveDateRange(from, to);
        var includeMargin = AnalyticsAuthorization.CanViewMargin(User);

        if (!compare)
        {
            var result = await _analytics.GetProductSalesTrendAsync(
                tenantId, store_id, productId, resolvedFrom, resolvedTo, group_by, includeMargin, ct);
            return result is null ? NotFound() : Ok(result);
        }

        var (cFrom, cTo) = ResolveCompareRange(resolvedFrom, resolvedTo, compareFrom, compareTo);
        var comparison = await _analytics.GetProductSalesTrendComparisonAsync(
            tenantId, store_id, productId, resolvedFrom, resolvedTo, group_by, includeMargin, cFrom, cTo, ct);
        return comparison is null ? NotFound() : Ok(comparison);
    }

    // ── helpers ───────────────────────────────────────────────────────────

    private static (DateOnly From, DateOnly To) ResolveDateRange(DateOnly? from, DateOnly? to)
    {
        var resolvedTo   = to   ?? DateOnly.FromDateTime(DateTime.UtcNow);
        var resolvedFrom = from ?? resolvedTo.AddDays(-30);
        return (resolvedFrom, resolvedTo);
    }

    // TASK-336: when the caller doesn't pass explicit compareFrom/compareTo, default to the
    // same-length period immediately preceding `from` (e.g. from=Jul1..to=Jul7 -> compare
    // Jun24..Jun30).
    private static (DateOnly From, DateOnly To) ResolveCompareRange(
        DateOnly from, DateOnly to, DateOnly? compareFrom, DateOnly? compareTo)
    {
        if (compareFrom.HasValue && compareTo.HasValue)
            return (compareFrom.Value, compareTo.Value);

        var lengthDays     = to.DayNumber - from.DayNumber;
        var resolvedTo     = from.AddDays(-1);
        var resolvedFrom   = from.AddDays(-lengthDays - 1);
        return (resolvedFrom, resolvedTo);
    }

    // Returns the tenant_id from JWT claim, or null for provider (cross-tenant access).
    private Guid? ResolveTenantId()
    {
        var tenantIdStr = User.FindFirst("tenant_id")?.Value;
        return Guid.TryParse(tenantIdStr, out var id) && id != Guid.Empty ? id : null;
    }

    private bool IsProvider() =>
        User.FindFirstValue(ClaimTypes.Role) == "provider";
}
