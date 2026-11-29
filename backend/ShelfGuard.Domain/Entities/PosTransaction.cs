namespace ShelfGuard.Domain.Entities;

public sealed class PosTransaction
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid TenantId { get; init; }
    public Guid StoreId { get; init; }
    public Guid? CashierId { get; init; }
    public Guid? ShiftId { get; init; }
    // Local sequential number, always assigned (offline-first, ADR-011)
    public string ReceiptNumber { get; init; } = string.Empty;
    // ДПС fiscal number; null until fiscalization completes
    public string? FiscalNumber { get; set; }
    public string PaymentType { get; init; } = "cash"; // cash / card / mixed
    public decimal TotalAmount { get; set; }
    public decimal TaxAmount { get; set; }
    /// <summary>Amount handed over by the customer; lets a replayed sale reproduce the same change (null for legacy rows).</summary>
    public decimal? TenderedAmount { get; init; }
    // completed / pending_fiscalization / fiscalized / fiscalization_failed / cancelled
    public string Status { get; set; } = "pending_fiscalization";
    /// <summary>
    /// Number of fiscalization attempts made so far (0 = never attempted).
    /// Incremented on each attempt regardless of outcome.
    /// When it reaches 5 the status is set to fiscalization_failed and no further retries are made.
    /// </summary>
    public int RetryCount { get; set; }
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;

    /// <summary>Optional CRM customer linked to this transaction.</summary>
    public Guid? CustomerId { get; set; }
    /// <summary>Optional loyalty membership linked to this transaction.</summary>
    public Guid? LoyaltyMembershipId { get; set; }
    public PosLoyaltyIdentification? LoyaltyIdentification { get; init; }
    public Guid? BenefitCodeId { get; init; }
    public string? BenefitCode { get; init; }
    public string? BenefitName { get; init; }
    public string? BenefitProofHash { get; init; }
    public decimal? BenefitDiscountAmount { get; init; }

    /// <summary>Register the sale was rung up on (FK to cash_registers; null for mobile/legacy sales).</summary>
    public Guid? CashRegisterId { get; set; }

    /// <summary>
    /// Client-generated idempotency key (offline-first register apps). Unique per tenant when set:
    /// replaying the same sale returns the already-stored transaction instead of duplicating it.
    /// </summary>
    public Guid? ClientTransactionId { get; init; }

    public bool PricingArchiveRequired { get; init; }
    public Erp.PosPricingSnapshot? PricingSnapshot { get; set; }

    public ICollection<PosTransactionItem> Items { get; init; } = new List<PosTransactionItem>();

    // Navigation properties
    public Location? Store { get; init; }
    public PosShift? Shift { get; init; }
    public Customer? Customer { get; init; }
    public LoyaltyMembership? LoyaltyMembership { get; init; }
}

public enum PosLoyaltyIdentification
{
    MobileQr = 1,
    CardNumber = 2,
    Phone = 3,
    AccountNumber = 4,
    PhysicalCard = 5,
}
