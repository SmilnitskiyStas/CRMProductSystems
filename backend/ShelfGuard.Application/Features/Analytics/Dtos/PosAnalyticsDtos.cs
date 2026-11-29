namespace ShelfGuard.Application.Features.Analytics.Dtos;

public sealed record PosAnalyticsSummaryDto(
    decimal TotalRevenue,
    int TransactionCount,
    decimal AverageTicket,
    decimal CashRevenue,
    decimal CardRevenue,
    int ShiftCount,
    DateOnly From,
    DateOnly To);

public sealed record PosRevenueTrendDto(
    IReadOnlyList<RevenueTrendPointDto> Points,
    string GroupBy);

public sealed record RevenueTrendPointDto(
    DateOnly Date,
    decimal Revenue,
    int Transactions);

// ── TASK-336: period comparison ─────────────────────────────────────────────

public sealed record PosSummaryComparisonDto(
    PosAnalyticsSummaryDto Current,
    PosAnalyticsSummaryDto? Comparison,
    decimal? RevenuePercentChange,
    decimal? TransactionCountPercentChange);

/// <summary>
/// Current/Comparison points are each sorted ascending by their own Date and not
/// zero-filled for gap days (matches PosRevenueTrendDto behavior). The frontend
/// should align series by day-offset from From/CompareFrom respectively, not by
/// raw array index, since either series can have missing days.
/// </summary>
public sealed record PosRevenueTrendComparisonDto(
    IReadOnlyList<RevenueTrendPointDto> Current,
    IReadOnlyList<RevenueTrendPointDto>? Comparison,
    string GroupBy,
    DateOnly From,
    DateOnly To,
    DateOnly? CompareFrom,
    DateOnly? CompareTo);

public sealed record PosTopProductsDto(
    IReadOnlyList<TopProductDto> Items);

public sealed record TopProductDto(
    Guid ProductId,
    string ProductName,
    string Barcode,
    decimal TotalRevenue,
    decimal TotalQuantity,
    int TransactionCount);

public sealed record PosCashierStatsDto(
    IReadOnlyList<CashierStatDto> Cashiers);

public sealed record CashierStatDto(
    Guid CashierId,
    string CashierName,
    decimal TotalRevenue,
    int TransactionCount,
    decimal AverageTicket,
    int ShiftCount);

// ── TASK-674+: on-demand per-store detail (pos/store-detail) ────────────────────────────────

/// <summary>
/// Lazy "Детальніше по магазину і касирах" payload for ONE store. <see cref="CostIncluded"/> is
/// false when the caller lacks AnalyticsAuthorization.CanViewMargin (ADR-027): then every Cost/
/// Profit field is null and the UI shows revenue only. When true, Profit = revenue of lines that
/// have Item.PricePurchase minus their cost (current purchase price applied retroactively — an
/// estimate); <see cref="CostCoveragePercent"/> is the share of revenue those lines represent so
/// the UI can flag incomplete cost data. Hours come from POS shifts (ClosedAt, or now for an open
/// shift) opened in the period.
/// </summary>
public sealed record PosStoreDetailDto(
    Guid StoreId,
    string StoreName,
    DateOnly From,
    DateOnly To,
    bool CostIncluded,
    decimal TotalRevenue,
    int TransactionCount,
    decimal AverageTicket,
    int ShiftCount,
    decimal HoursWorked,
    decimal? TotalCost,
    decimal? TotalProfit,
    decimal? CostCoveragePercent,
    IReadOnlyList<CashierDetailDto> Cashiers);

public sealed record CashierDetailDto(
    Guid CashierId,
    string CashierName,
    decimal TotalRevenue,
    int TransactionCount,
    decimal AverageTicket,
    int ShiftCount,
    decimal HoursWorked,
    decimal? RevenuePerHour,
    decimal? Cost,
    decimal? Profit,
    decimal? CostCoveragePercent);

/// <summary>Raw aggregates from the repository; <see cref="PosStoreDetailBuilder"/> derives the DTO.</summary>
public sealed record PosStoreDetailRaw(
    string StoreName,
    IReadOnlyList<PosCashierSalesRaw> Sales,
    IReadOnlyList<PosShiftRaw> Shifts,
    IReadOnlyList<PosCashierCostRaw> Costs);

public sealed record PosCashierSalesRaw(Guid CashierId, string CashierName, decimal Revenue, int Transactions);

public sealed record PosShiftRaw(Guid? CashierId, DateTime OpenedAt, DateTime? ClosedAt);

/// <summary>RevenueWithCost = revenue of sale lines whose item has a purchase price; Cost = their cost.</summary>
public sealed record PosCashierCostRaw(Guid CashierId, decimal RevenueWithCost, decimal Cost);

public static class PosStoreDetailBuilder
{
    public static PosStoreDetailDto Build(
        Guid storeId, DateOnly from, DateOnly to, bool includeCost, DateTime nowUtc, PosStoreDetailRaw raw)
    {
        var shiftsByCashier = raw.Shifts
            .Where(s => s.CashierId.HasValue)
            .GroupBy(s => s.CashierId!.Value)
            .ToDictionary(g => g.Key, g => (
                Count: g.Count(),
                Hours: g.Sum(s => Hours(s, nowUtc))));
        var costByCashier = raw.Costs.ToDictionary(c => c.CashierId);

        var cashiers = raw.Sales
            .Select(s =>
            {
                shiftsByCashier.TryGetValue(s.CashierId, out var sh);
                var hours = Math.Round(sh.Hours, 2);
                decimal? cost = null, profit = null, coverage = null;
                if (includeCost)
                {
                    costByCashier.TryGetValue(s.CashierId, out var c);
                    cost = c?.Cost ?? 0m;
                    profit = (c?.RevenueWithCost ?? 0m) - cost;
                    coverage = Coverage(c?.RevenueWithCost ?? 0m, s.Revenue);
                }
                return new CashierDetailDto(
                    s.CashierId, s.CashierName, s.Revenue, s.Transactions,
                    s.Transactions > 0 ? s.Revenue / s.Transactions : 0m,
                    sh.Count, hours,
                    hours > 0 ? Math.Round(s.Revenue / hours, 2) : null,
                    cost, profit, coverage);
            })
            .OrderByDescending(c => c.TotalRevenue)
            .ToList();

        var revenue = cashiers.Sum(c => c.TotalRevenue);
        var tx = cashiers.Sum(c => c.TransactionCount);
        var withCost = raw.Costs.Sum(c => c.RevenueWithCost);
        var totalCost = includeCost ? raw.Costs.Sum(c => c.Cost) : (decimal?)null;

        return new PosStoreDetailDto(
            storeId, raw.StoreName, from, to, includeCost,
            revenue, tx, tx > 0 ? revenue / tx : 0m,
            raw.Shifts.Count,
            Math.Round(raw.Shifts.Sum(s => Hours(s, nowUtc)), 2),
            totalCost,
            includeCost ? withCost - totalCost : null,
            includeCost ? Coverage(withCost, revenue) : null,
            cashiers);
    }

    private static decimal Hours(PosShiftRaw s, DateTime nowUtc)
    {
        var end = s.ClosedAt ?? nowUtc;
        return end > s.OpenedAt ? (decimal)(end - s.OpenedAt).TotalHours : 0m;
    }

    private static decimal Coverage(decimal revenueWithCost, decimal revenue)
        => revenue > 0 ? Math.Round(revenueWithCost / revenue * 100m, 1) : 0m;
}

// ── TASK-482: single-product sales trend (row-click drill-down from pos/top-products) ───────

/// <summary>
/// Day/week revenue+quantity trend for one product. <see cref="MarginAmount"/> on each point is
/// null unless the caller cleared AnalyticsAuthorization.CanViewMargin (ADR-027) — same "оцінна
/// маржа" retroactive-cost-basis caveat as GetCategoryProductBreakdownAsync (TASK-481): current
/// Item.PricePurchase applied retroactively, not the batch cost at the time of each historical
/// sale. See <see cref="ProductSalesTrendComparisonDto"/> (TASK-590) for the compare-mode variant.
/// </summary>
public sealed record ProductSalesTrendDto(
    Guid ProductId,
    string ProductName,
    IReadOnlyList<ProductSalesTrendPointDto> Points,
    string GroupBy);

public sealed record ProductSalesTrendPointDto(
    DateOnly Date,
    decimal Revenue,
    decimal Quantity,
    int TransactionCount,
    decimal? MarginAmount);

// ── TASK-590: single-product sales trend vs. baseline comparison (Events calendar — a product
// linked to a demand event, e.g. Easter → paska bread, sold during the event's date window vs.
// the equal-length period immediately preceding it) ─────────────────────────────────────────

/// <summary>
/// Compare-mode variant of <see cref="ProductSalesTrendDto"/>: current window vs. baseline
/// (equal-length period immediately preceding <see cref="From"/> by default — see
/// AnalyticsController.ResolveCompareRange). <see cref="Comparison"/> points are not zero-filled
/// for gap days, same convention as <see cref="ProductSalesTrendDto"/>/
/// <see cref="PosRevenueTrendComparisonDto"/> — the frontend should align series by day-offset
/// from <see cref="From"/>/<see cref="CompareFrom"/>, not raw array index. <see cref="Comparison"/>
/// is an empty list (never null) when the product had zero sales in the baseline window — a
/// routine case (product only started selling recently, or genuinely had none before the event),
/// not an error. *PercentChange is null when the corresponding baseline total is zero (see
/// AnalyticsService.PercentChange's "previous == 0 → null" convention).
/// </summary>
public sealed record ProductSalesTrendComparisonDto(
    Guid ProductId,
    string ProductName,
    IReadOnlyList<ProductSalesTrendPointDto> Current,
    IReadOnlyList<ProductSalesTrendPointDto> Comparison,
    string GroupBy,
    DateOnly From, DateOnly To,
    DateOnly CompareFrom, DateOnly CompareTo,
    decimal CurrentTotalRevenue, decimal ComparisonTotalRevenue, decimal? RevenuePercentChange,
    decimal CurrentTotalQuantity, decimal ComparisonTotalQuantity, decimal? QuantityPercentChange);

// ── TASK-490: worst-performing products / dead stock (pos/worst-products) ───────────────────

/// <summary>
/// The dead-stock counterpart to <see cref="PosTopProductsDto"/> -- but not simply that query
/// sorted ascending. That query groups PosTransactionItems, so a product with zero sales in the
/// period never appears at all (no rows to group). This DTO's source query instead starts from
/// the catalog/stock side (active items currently on-hand) and LEFT-JOINs the sales rollup, so a
/// zero-sale product still shows up with <see cref="WorstProductRowDto.SalesRevenue"/> == 0.
/// <see cref="WorstProductRowDto.CurrentStock"/> is what makes a zero-revenue row actionable --
/// it's the evidence of exactly how many units are sitting unsold. Products are ordered ascending
/// by SalesRevenue (worst/zero first) and capped at the caller's `limit`.
/// </summary>
public sealed record WorstProductsDto(
    IReadOnlyList<WorstProductRowDto> Products);

public sealed record WorstProductRowDto(
    Guid ProductId,
    string ProductName,
    decimal SalesRevenue,
    decimal UnitsSold,
    int TransactionCount,
    decimal CurrentStock);

public sealed record PosCustomerCoverageRowDto(
    DateOnly Month,
    Guid StoreId,
    string? StoreName,
    int ReceiptCount,
    int CustomerReceiptCount,
    int MembershipOnlyReceiptCount);

public sealed record PosLoyaltySalesRowDto(
    int? Identification,
    bool HasCustomerLink,
    int ReceiptCount,
    decimal Sales,
    decimal ItemDiscounts,
    decimal PromotionRuleDiscounts,
    decimal PointsAccrued,
    decimal PointsRedeemed);
