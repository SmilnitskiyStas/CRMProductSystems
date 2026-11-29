using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace ShelfGuard.Application.Features.Pos;

public sealed record PosBenefitSettings(Guid Id, string Code, string Name, bool Enabled,
    DateTime? StartsAt, DateTime? EndsAt, Guid[] StoreIds, decimal DiscountPercent,
    bool StackWithLoyaltyDiscount, bool AllowBonusRedemption, bool AllowBonusAccrual);

public sealed record SavePosBenefitCode(
    [Required, RegularExpression(@"\A[0-9]{4,12}\z")] string Code,
    [Required, StringLength(120)] string Name,
    bool Enabled,
    DateTimeOffset? StartsAt,
    DateTimeOffset? EndsAt,
    [Required, MaxLength(250)] Guid[] StoreIds,
    [Range(typeof(decimal), "0", "100")] decimal? DiscountPercent = null,
    bool? StackWithLoyaltyDiscount = null,
    bool? AllowBonusRedemption = null,
    bool? AllowBonusAccrual = null);

public sealed record PosBenefitStore(Guid Id, string Name);
public sealed record PosBenefitConfiguration(IReadOnlyList<PosBenefitSettings> Codes, IReadOnlyList<PosBenefitStore> Stores,
    bool CanUseAllStores);
public sealed record PosBenefitIdentity(Guid Id, string Code, string Name)
{
    public decimal DiscountPercent { get; init; }
    public bool StackWithLoyaltyDiscount { get; init; }
    public bool AllowBonusRedemption { get; init; } = true;
    public bool AllowBonusAccrual { get; init; } = true;

    [JsonIgnore]
    public bool RequiresPricing => DiscountPercent > 0 || !AllowBonusRedemption || !AllowBonusAccrual;
}
public sealed record PosBenefitGrant(PosBenefitIdentity Benefit, string Proof, DateTime ExpiresAt);
public sealed record PosReceiptBenefit(Guid Id, string Code, string Name);
public sealed record PosBenefitSnapshot(Guid TenantId, Guid StoreId, Guid RegisterId, PosBenefitIdentity Benefit,
    DateTime IssuedAt, DateTime? StartsAt, DateTime ExpiresAt);

public interface IPosBenefitProofs
{
    string Issue(PosBenefitSnapshot snapshot);
    PosBenefitIdentity? Read(string proof, Guid tenant, Guid store, Guid register, DateTime soldAt);
}

public interface IPosBenefitCodes
{
    Task<PosBenefitConfiguration?> ListAsync(CancellationToken ct);
    Task<(PosBenefitSettings? Settings, int Status)> SaveAsync(Guid? id, SavePosBenefitCode request, CancellationToken ct);
    Task<(PosBenefitGrant? Grant, int Status)> ResolveAsync(Guid tenant, Guid register, string scan,
        CancellationToken ct, int pricingVersion = 0);
}
