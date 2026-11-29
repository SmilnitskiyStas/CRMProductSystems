namespace ShelfGuard.Domain.Entities;

public sealed class PosBenefitCode
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid TenantId { get; init; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public bool Enabled { get; set; }
    public DateTime? StartsAt { get; set; }
    public DateTime? EndsAt { get; set; }
    public Guid[] StoreIds { get; set; } = [];
    public decimal DiscountPercent { get; set; }
    public bool StackWithLoyaltyDiscount { get; set; }
    public bool AllowBonusRedemption { get; set; } = true;
    public bool AllowBonusAccrual { get; set; } = true;
}
