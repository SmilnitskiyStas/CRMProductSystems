namespace ShelfGuard.Application.Features.Pos.Dtos;

// ── Request DTOs ───────────────────────────────────────────────────────────

public sealed record OpenShiftRequest(
    Guid StoreId,
    decimal? OpeningCash = null);

/// <summary>
/// TASK-356: cash-drawer reconciliation at shift close. Optional for backward
/// compatibility — existing clients (mobile app) that send no body at all still close
/// the shift exactly as before, with no reconciliation performed.
/// </summary>
/// <param name="ActualClosingCash">Cash counted by the cashier at close. Must be &gt;= 0
/// when provided. Compared against ExpectedCashAmount (OpeningCash + cash-only sales for
/// the shift) to compute CashDiscrepancy in the response.</param>
public sealed record CloseShiftRequest(decimal? ActualClosingCash = null);

/// <param name="CustomerId">
/// TASK-405 (Loyalty Фаза 0): optional CRM customer to attribute this sale to. Sets
/// PosTransaction.CustomerId and updates Customer.TotalOrders/TotalSpent — independent of
/// LoyaltyMembershipId (a sale can carry a customer with no loyalty membership at all).
/// </param>
/// <param name="LoyaltyMembershipId">
/// Optional loyalty membership to accrue bonus on (and redeem from, with RedeemAmount).
/// Omitting all three new fields behaves exactly as before this task.
/// </param>
/// <param name="RedeemAmount">Bonus amount to redeem against this sale. Requires LoyaltyMembershipId.</param>
public sealed record CreateSaleRequest(
    Guid ShiftId,
    IReadOnlyList<SaleItemRequest> Items,
    string PaymentType,     // "Cash" | "Card"
    decimal PaymentAmount,
    Guid? CustomerId = null,
    Guid? LoyaltyMembershipId = null,
    decimal? RedeemAmount = null,
    // Offline-first register apps: client-generated idempotency key. Replaying the same key
    // returns the already-stored sale instead of creating a duplicate. Required in batch sync.
    Guid? ClientTransactionId = null,
    // Offline sync attribution (batch only). CashierId = the operator who actually rang the sale
    // when a different operator's token flushes the queue; OccurredAt = client UTC time of the sale.
    // The server only honours a foreign CashierId if that cashier really had a session on this
    // register at OccurredAt. On POST /sales a CashierId different from the token is a 400 and
    // OccurredAt is ignored.
    Guid? CashierId = null,
    DateTime? OccurredAt = null,
    decimal? ExpectedTotal = null,
    // pr1: authenticated whole promotion set, paired with the renderer-independent local basket.
    // Omitted on pre-existing outbox rows; those retain the legacy protocol.
    string? PromotionSnapshot = null,
    IReadOnlyList<ExpectedPriceSegment>? ExpectedPriceSegments = null,
    string? LoyaltySnapshot = null,
    string? LoyaltyIdentificationProof = null,
    string? BenefitProof = null);

public sealed record ExpectedPriceSegment(int Line, decimal Quantity, decimal UnitPrice,
    Guid? RuleId = null, Guid? VersionId = null);

/// <summary>Offline sync: queued sales (max 100) submitted together; each item is idempotent.</summary>
public sealed record BatchSalesRequest(IReadOnlyList<CreateSaleRequest> Sales);

/// <param name="Status">created | duplicate (already stored, original returned) | failed</param>
public sealed record BatchSaleItemResultDto(
    Guid? ClientTransactionId,
    string Status,
    SaleDto? Sale,
    string? Error,
    int? ErrorStatusCode);

public sealed record BatchSalesResultDto(IReadOnlyList<BatchSaleItemResultDto> Results);

public sealed record SaleItemRequest(
    string Barcode,
    decimal Quantity,
    string? PriceSnapshot = null);

// ── Response DTOs ──────────────────────────────────────────────────────────

public sealed record ShiftDto(
    Guid ShiftId,
    Guid StoreId,
    string Status,              // Opening | Open | OpenFailed | Closing | Closed | CloseFailed
    DateTime OpenedAt,
    DateTime? ClosedAt,
    string? ProviderShiftId,
    string FiscalStatus,        // mirror of Status for the fiscal layer
    decimal TotalSales,
    int? ShiftNumber,
    decimal? OpeningCash = null,
    // TASK-356: cash reconciliation. ClosingCash is what the cashier counted at close
    // (null until CloseShiftAsync is called with a non-null ActualClosingCash).
    // ExpectedCashAmount = OpeningCash + sum of this shift's CASH-only sales (card
    // payments never touch the physical drawer). CashDiscrepancy = ClosingCash -
    // ExpectedCashAmount: positive = surplus, negative = shortage, null = not
    // reconciled (shift still open, or closed without a cash count).
    decimal? ClosingCash = null,
    decimal? ExpectedCashAmount = null,
    decimal? CashDiscrepancy = null);

public sealed record SaleDto(
    Guid TransactionId,
    Guid ShiftId,
    IReadOnlyList<SaleItemDto> Items,
    decimal Subtotal,
    string PaymentType,
    decimal PaymentAmount,
    decimal Change,
    string FiscalStatus,    // pending_fiscalization | fiscalized
    string? FiscalNumber,
    string ReceiptNumber,
    DateTime CreatedAt,
    // TASK-405 (Loyalty Фаза 0): null when the sale had no LoyaltyMembershipId. Balance is
    // the membership's balance AFTER this sale's accrual/redemption — lets the register
    // display an up-to-date figure without a second call (resolve-code's own balance
    // snapshot is from before this sale).
    decimal? LoyaltyAccrued = null,
    decimal? LoyaltyRedeemed = null,
    decimal? LoyaltyBalance = null,
    // TASK-410: CRM customer attributed to this sale (PosTransaction.CustomerId, written
    // since TASK-405 but never mapped back into this DTO until now). Null when no customer
    // was attached at sale time.
    Guid? CustomerId = null,
    string? CustomerName = null,
    PosReceiptBenefit? Benefit = null,
    decimal? BenefitDiscountAmount = null);

public sealed record SaleItemDto(
    Guid ProductId,
    string ProductName,
    string Barcode,
    decimal Quantity,
    decimal UnitPrice,
    decimal DiscountAmount,
    decimal Total,
    // Promotion rule that priced this (sub-)line, with its receipt label; null otherwise.
    Guid? PromotionRuleId = null,
    string? PromotionLabel = null,
    decimal? VatRate = null,
    decimal? VatAmount = null,
    decimal? TaxableAmount = null);

public sealed record SalesListDto(
    IReadOnlyList<SaleDto> Items,
    decimal TotalAmount);

// ── Fiscalization retry DTOs ───────────────────────────────────────────────

/// <summary>Slim summary of a transaction awaiting fiscalization retry.</summary>
public sealed record PendingFiscalizationDto(
    Guid Id,
    Guid ShiftId,
    Guid TenantId,
    DateTime CreatedAt,
    int RetryCount,
    IReadOnlyList<SaleItemDto> Items,
    decimal Total);

/// <summary>Result of a single fiscalization attempt (for retry endpoint response).</summary>
public sealed record FiscalizeResultDto(
    bool Ok,
    string? FiscalNumber = null,
    string? Error = null);
