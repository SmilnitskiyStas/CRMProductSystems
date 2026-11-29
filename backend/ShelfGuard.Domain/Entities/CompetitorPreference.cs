namespace ShelfGuard.Domain.Entities;

public sealed class CompetitorPreference
{
    public Guid Id { get; init; }
    public Guid TenantId { get; init; }
    public Guid? LocationId { get; init; }
    public string? City { get; init; }
    public string[] RetailerIds { get; init; } = [];
    public DateTime UpdatedAt { get; init; }
}
