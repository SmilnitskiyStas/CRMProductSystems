namespace ShelfGuard.Application.Features.Loyalty;

public interface IPhysicalLoyaltyCards
{
    Task<PhysicalCardSettings?> GetAsync(Guid tenant, Guid customer, CancellationToken ct);
    Task<PhysicalCardUpdate> SetAsync(Guid tenant, Guid customer, string? code, CancellationToken ct);
    Task<PhysicalCardLookup> ResolveAsync(Guid tenant, Guid register, string code, CancellationToken ct);
    Task<bool> VerifyAsync(string proof, Guid tenant, Guid store, Guid register, Guid customer, DateTime soldAt, CancellationToken ct);
}

public sealed record PhysicalCardSettings([property: System.Text.Json.Serialization.JsonRequired] string? Code);
public sealed record PhysicalCardUpdate(PhysicalCardSettings? Settings, int? ErrorStatus);
public sealed record PhysicalCardLookup(PhysicalCardResolution? Match, int? ErrorStatus);
public sealed record PhysicalCardResolution(Guid CustomerId, string CustomerName, string LoyaltyIdentificationProof,
    DateTime LoyaltyIdentificationExpiresAt);
