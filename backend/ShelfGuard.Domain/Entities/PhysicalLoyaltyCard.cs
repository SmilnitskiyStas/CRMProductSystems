namespace ShelfGuard.Domain.Entities;

public sealed class PhysicalLoyaltyCard
{
    public Guid TenantId { get; init; }
    public Guid CustomerId { get; init; }
    public Guid RevisionId { get; init; }
    public string Code { get; init; } = string.Empty;
    public Customer? Customer { get; init; }
}
