using ShelfGuard.Domain.Entities;

namespace ShelfGuard.Domain.Interfaces;

public interface ICompetitorPreferenceRepository
{
    Task<CompetitorPreference?> GetAsync(Guid tenantId, Guid? locationId, CancellationToken ct = default);
    Task UpsertAsync(Guid tenantId, Guid? locationId, string? city, IReadOnlyList<string> retailerIds,
        CancellationToken ct = default);
}
