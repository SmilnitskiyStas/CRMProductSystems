using Microsoft.EntityFrameworkCore;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Infrastructure.Data;
using ShelfGuard.Infrastructure.Data.Repositories;
using Xunit;

namespace ShelfGuard.Tests.Locations;

public sealed class ZoneStockStatusTests
{
    [Fact]
    public async Task Summary_CoversAllBatches_PlannedUnplacedStock_AndExplicitPlacement()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"zone-summary-{Guid.NewGuid()}").Options);
        var today = new DateOnly(2026, 11, 19);
        var tenantId = Guid.NewGuid();
        var store = new Location { TenantId = tenantId, Name = "Store" };
        var otherStore = new Location { TenantId = tenantId, Name = "Other" };
        var zone = new LocationZone { LocationId = store.Id, Name = "Fridge", IsActive = true };
        var otherZone = new LocationZone { LocationId = store.Id, Name = "Other", IsActive = true };
        var item = new Item { TenantId = tenantId, Name = "Milk" };
        var unrelated = new Item { TenantId = tenantId, Name = "Unrelated" };
        db.Locations.AddRange(store, otherStore);
        db.LocationZones.AddRange(zone, otherZone);
        db.Items.AddRange(item, unrelated);
        // The same product on multiple shelves and a zone tag must not multiply its batches.
        db.ShelfItems.AddRange(
            new ShelfItem { TenantId = tenantId, ZoneId = zone.Id, ShelfId = Guid.NewGuid(), ItemId = item.Id },
            new ShelfItem { TenantId = tenantId, ZoneId = zone.Id, ShelfId = Guid.NewGuid(), ItemId = item.Id });
        db.ItemZoneAssignments.Add(new ItemZoneAssignment { TenantId = tenantId, ZoneId = zone.Id, ItemId = item.Id });
        for (var i = 0; i < 220; i++)
            db.ProductStocks.Add(new ProductStock { TenantId = tenantId, StoreId = store.Id, ProductId = item.Id, Quantity = 1, ExpiryDate = today.AddDays(40) });
        db.ProductStocks.AddRange(
            new ProductStock { TenantId = tenantId, StoreId = store.Id, ProductId = item.Id, Quantity = 1, ExpiryDate = today.AddDays(-1) },
            new ProductStock { TenantId = tenantId, StoreId = store.Id, ZoneId = zone.Id, ProductId = item.Id, Quantity = 1, ExpiryDate = today.AddDays(1) },
            new ProductStock { TenantId = tenantId, StoreId = store.Id, ZoneId = zone.Id, ProductId = unrelated.Id, Quantity = 1, ExpiryDate = today },
            new ProductStock { TenantId = tenantId, StoreId = store.Id, ZoneId = otherZone.Id, ProductId = item.Id, Quantity = 1, ExpiryDate = today.AddDays(-1) },
            new ProductStock { TenantId = tenantId, StoreId = otherStore.Id, ProductId = item.Id, Quantity = 1, ExpiryDate = today.AddDays(-1) },
            new ProductStock { TenantId = tenantId, StoreId = store.Id, ProductId = item.Id, Quantity = 0, ExpiryDate = today.AddDays(-1) },
            new ProductStock { TenantId = tenantId, StoreId = store.Id, ProductId = unrelated.Id, Quantity = 1, ExpiryDate = today.AddDays(-1) });
        await db.SaveChangesAsync();

        var result = await new LocationRepository(db).GetZoneStockStatusAsync(store.Id, today);

        var fridge = Assert.Single(result, r => r.ZoneId == zone.Id);
        Assert.Equal(220, fridge.Safe);
        Assert.Equal(1, fridge.Critical);
        Assert.Equal(2, fridge.Expired);
        Assert.Equal(221, fridge.Unplaced);
        var elsewhere = Assert.Single(result, r => r.ZoneId == otherZone.Id);
        Assert.Equal(1, elsewhere.Expired);
        Assert.Equal(0, elsewhere.Unplaced);
    }
}
