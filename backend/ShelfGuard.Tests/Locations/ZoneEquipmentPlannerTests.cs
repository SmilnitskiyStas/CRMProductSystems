using System.Text.Json;
using NSubstitute;
using ShelfGuard.Application.Features.Locations;
using ShelfGuard.Application.Features.Locations.Dtos;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using Xunit;

namespace ShelfGuard.Tests.Locations;

public sealed class ZoneEquipmentPlannerTests
{
    private static ZoneEquipmentRequest Example => new(100, 50, 3, 3, 2, 1, 1, 1);

    [Fact]
    public void SixBaskets_FitInsideWalls_WithRealDimensionsAndUniqueShelfIds()
    {
        var result = ZoneEquipmentPlanner.Build(Example);
        Assert.Null(result.Error);
        Assert.Equal(6, result.Sections);
        using var json = JsonDocument.Parse(result.Position!);
        var equipment = json.RootElement.GetProperty("equipment");
        Assert.Equal(46.5m, equipment.GetProperty("basketWidthCm").GetDecimal());
        Assert.Equal(14m, equipment.GetProperty("basketDepthCm").GetDecimal());
        var items = json.RootElement.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(6, items.Select(i => i.GetProperty("shelfId").GetGuid()).Distinct().Count());
        Assert.All(items, i => {
            Assert.True(i.GetProperty("placed").GetBoolean());
            Assert.True(i.GetProperty("x").GetDecimal() >= 40 + 3 * 8);
            Assert.True(i.GetProperty("x").GetDecimal() + i.GetProperty("w").GetDecimal() <= 40 + 97 * 8);
            Assert.True(i.GetProperty("y").GetDecimal() + i.GetProperty("h").GetDecimal() <= 40 + 47 * 8);
        });
    }

    [Fact]
    public void EachBasketCanBeSplitIntoTwoProductSections()
    {
        var result = ZoneEquipmentPlanner.Build(Example with { CompartmentColumns = 2 });
        Assert.Null(result.Error);
        Assert.Equal(12, result.Sections);
        using var json = JsonDocument.Parse(result.Position!);
        var items = json.RootElement.GetProperty("items").EnumerateArray().ToList();
        Assert.All(items, item => Assert.Equal(22.75m, item.GetProperty("equipmentCell").GetProperty("widthCm").GetDecimal()));
        Assert.Equal(6, items.Select(i => i.GetProperty("equipmentCell").GetProperty("basketNumber").GetInt32()).Distinct().Count());
    }

    [Fact]
    public void ThreeColumns_AllowDecimalRoundingWhenAutomaticallyFitting()
        => Assert.Null(ZoneEquipmentPlanner.Build(Example with { Columns = 3 }).Error);

    [Fact]
    public void ManualBasketSizes_KeepTheirDimensions()
    {
        var result = ZoneEquipmentPlanner.Build(Example with { BasketWidthCm = 40, BasketDepthCm = 12 });
        Assert.Null(result.Error);
        using var json = JsonDocument.Parse(result.Position!);
        Assert.Equal(40m, json.RootElement.GetProperty("equipment").GetProperty("basketWidthCm").GetDecimal());
    }

    [Fact]
    public void TwoFiftyCentimetreBaskets_DoNotFitInOneMetreWithWalls()
        => Assert.NotNull(ZoneEquipmentPlanner.Build(Example with { BasketWidthCm = 50 }).Error);

    [Theory]
    [InlineData(0, 2, 1, 1)]
    [InlineData(3, -1, 1, 1)]
    [InlineData(20, 20, 10, 10)]
    public void InvalidOrExcessiveSections_AreRejected(int rows, int columns, int partRows, int partColumns)
        => Assert.NotNull(ZoneEquipmentPlanner.Build(Example with { Rows = rows, Columns = columns, CompartmentRows = partRows, CompartmentColumns = partColumns }).Error);

    [Fact]
    public void WallsAndInternalPartitionsMustLeaveRoomForProducts()
    {
        Assert.NotNull(ZoneEquipmentPlanner.Build(Example with { WallCm = 30 }).Error);
        Assert.NotNull(ZoneEquipmentPlanner.Build(Example with { DividerCm = 50, CompartmentColumns = 2 }).Error);
        Assert.NotNull(ZoneEquipmentPlanner.Build(Example with { BasketWidthCm = decimal.MaxValue }).Error);
    }

    [Fact]
    public async Task CreateZone_GeneratesPersistedSections_WhileLegacyZonesKeepTheirLayout()
    {
        var repo = Substitute.For<ILocationRepository>();
        var location = new Location { TenantId = Guid.NewGuid() };
        repo.GetByIdAsync(location.Id, Arg.Any<CancellationToken>()).Returns(location);
        var service = new LocationService(repo, Substitute.For<IUserLocationRepository>(), Substitute.For<IGeocodingClient>());
        var (zone, error) = await service.CreateZoneAsync(location.Id, new CreateZoneRequest("Freezer", "freezer", null, 1, -22, -18, Example));
        Assert.Null(error);
        Assert.Equal(6, zone!.ShelvesCount);
        Assert.Contains("equipmentCell", zone.Position);
        var (legacy, legacyError) = await service.CreateZoneAsync(location.Id, new CreateZoneRequest("Legacy", "shelf", "{\"items\":[]}", 2, null, null));
        Assert.Null(legacyError);
        Assert.Equal("{\"items\":[]}", legacy!.Position);
        var (invalid, invalidError) = await service.CreateZoneAsync(location.Id, new CreateZoneRequest("Invalid", "freezer", null, 1, null, null, Example with { BasketWidthCm = 60 }));
        Assert.Null(invalid);
        Assert.NotNull(invalidError);
        await repo.Received(2).AddZoneAsync(Arg.Any<LocationZone>(), Arg.Any<CancellationToken>());
    }
}
