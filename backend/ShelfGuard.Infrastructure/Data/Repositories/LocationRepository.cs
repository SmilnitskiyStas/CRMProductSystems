using Microsoft.EntityFrameworkCore;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Application.Features.Stock;

namespace ShelfGuard.Infrastructure.Data.Repositories;

public sealed class LocationRepository : ILocationRepository
{
    private readonly AppDbContext _db;

    /// <summary>Ukrainian-collation ordering only where the provider supports it (Npgsql).</summary>
    private bool Uk => _db.Database.IsNpgsql();

    public LocationRepository(AppDbContext db) => _db = db;

    public Task<List<Location>> GetAllAsync(CancellationToken ct = default) =>
        _db.Locations
            .Include(s => s.Zones.Where(z => z.IsActive))
            .OrderByUk(s => s.Name, Uk)
            .ToListAsync(ct);

    public Task<Location?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
        _db.Locations
            .Include(s => s.Zones.Where(z => z.IsActive))
            .FirstOrDefaultAsync(s => s.Id == id, ct);

    public Task<List<LocationZone>> GetZonesAsync(Guid locationId, CancellationToken ct = default) =>
        _db.LocationZones
            .Where(z => z.LocationId == locationId)
            .OrderByUk(z => z.Name, Uk)
            .ToListAsync(ct);

    public Task<LocationZone?> GetZoneByIdAsync(Guid zoneId, CancellationToken ct = default) =>
        _db.LocationZones.FirstOrDefaultAsync(z => z.Id == zoneId, ct);

    public async Task<List<ZoneStockStatusCounts>> GetZoneStockStatusAsync(Guid locationId, DateOnly today, CancellationToken ct = default)
    {
        var critical = today.AddDays(StockStatus.CriticalDays);
        var warning = today.AddDays(StockStatus.WarningDays);
        // Keep explicit physical placement authoritative. Unplaced batches contribute only to
        // zones where this product is planned/tagged, and are marked separately in the tooltip.
        // EXISTS avoids duplicate counts when an item is on multiple shelves of one zone.
        var rows = await _db.LocationZones.Where(z => z.LocationId == locationId && z.IsActive)
            .SelectMany(z => _db.ProductStocks.Where(s => s.StoreId == locationId && s.Quantity > 0
                && (s.ZoneId == z.Id || (s.ZoneId == null
                    && (_db.ShelfItems.Any(i => i.ZoneId == z.Id && i.ItemId == s.ProductId)
                        || _db.ItemZoneAssignments.Any(a => a.ZoneId == z.Id && a.ItemId == s.ProductId))))),
                (z, s) => new { ZoneId = z.Id, s.ExpiryDate, Unplaced = s.ZoneId == null })
            .GroupBy(r => r.ZoneId)
            .Select(g => new {
                ZoneId = g.Key,
                Safe = g.Count(r => r.ExpiryDate > warning),
                Warning = g.Count(r => r.ExpiryDate > critical && r.ExpiryDate <= warning),
                Critical = g.Count(r => r.ExpiryDate > today && r.ExpiryDate <= critical),
                Expired = g.Count(r => r.ExpiryDate <= today),
                Unplaced = g.Count(r => r.Unplaced),
            }).ToListAsync(ct);
        return rows.Select(r => new ZoneStockStatusCounts(r.ZoneId, r.Safe, r.Warning, r.Critical, r.Expired, r.Unplaced)).ToList();
    }

    // TASK-714: sibling of GetZoneByIdAsync with Location included, for ItemService's cross-tenant
    // guard (zone.Location.TenantId) when assigning a product to a zone.
    public Task<LocationZone?> GetZoneWithLocationAsync(Guid zoneId, CancellationToken ct = default) =>
        _db.LocationZones
            .Include(z => z.Location)
            .FirstOrDefaultAsync(z => z.Id == zoneId, ct);

    public async Task AddAsync(Location location, CancellationToken ct = default) =>
        await _db.Locations.AddAsync(location, ct);

    public async Task AddZoneAsync(LocationZone zone, CancellationToken ct = default) =>
        await _db.LocationZones.AddAsync(zone, ct);

    public void Update(Location location) => _db.Locations.Update(location);

    public void UpdateZone(LocationZone zone) => _db.LocationZones.Update(zone);

    public Task SaveChangesAsync(CancellationToken ct = default) =>
        _db.SaveChangesAsync(ct);
}
