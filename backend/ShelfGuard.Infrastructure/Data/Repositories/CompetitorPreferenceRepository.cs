using Microsoft.EntityFrameworkCore;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Infrastructure.Data.Repositories;

public sealed class CompetitorPreferenceRepository(AppDbContext db) : ICompetitorPreferenceRepository
{
    public Task<CompetitorPreference?> GetAsync(Guid tenantId, Guid? locationId, CancellationToken ct = default) =>
        db.CompetitorPreferences.AsNoTracking()
            .SingleOrDefaultAsync(row => row.TenantId == tenantId && row.LocationId == locationId, ct);

    public async Task UpsertAsync(Guid tenantId, Guid? locationId, string? city, IReadOnlyList<string> retailerIds,
        CancellationToken ct = default)
    {
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO competitor_preferences ("TenantId", "LocationId", "City", "RetailerIds")
            VALUES ({tenantId}, CAST({locationId} AS uuid), CAST({city} AS text), {retailerIds.ToArray()})
            ON CONFLICT ("TenantId", "LocationId") DO UPDATE SET
                "City" = EXCLUDED."City",
                "RetailerIds" = EXCLUDED."RetailerIds",
                "UpdatedAt" = NOW()
            """, ct);
    }
}
