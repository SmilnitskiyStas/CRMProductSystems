using NSubstitute;
using ShelfGuard.Application.Features.CompetitorPrices;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Constants;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using Xunit;

namespace ShelfGuard.Tests.CompetitorPrices;

public sealed class CompetitorPreferenceServiceTests
{
    private readonly Guid _tenantId = Guid.NewGuid();
    private readonly Guid _locationId = Guid.NewGuid();
    private readonly ICompetitorPreferenceRepository _preferences = Substitute.For<ICompetitorPreferenceRepository>();
    private readonly ILocationRepository _locations = Substitute.For<ILocationRepository>();
    private readonly IWorkAccessContext _work = Substitute.For<IWorkAccessContext>();

    [Fact]
    public async Task GetAsync_LocationInheritsCompanyPreferencesUntilItsOwnSelectionIsSaved()
    {
        var service = ForRole(AppRoles.StoreManager, _locationId);
        _preferences.GetAsync(_tenantId, null, CancellationToken.None)
            .Returns(new CompetitorPreference { City = "Київ", RetailerIds = ["atb", "fora"] });

        var inherited = (await service.GetAsync(_tenantId, _locationId, CancellationToken.None)).Data!;
        Assert.True(inherited.Inherited);
        Assert.True(inherited.HasPreferences);
        Assert.True(inherited.CanEdit);
        Assert.Equal("Київ", inherited.City);
        Assert.Equal(new[] { "atb", "fora" }, inherited.RetailerIds);

        _preferences.GetAsync(_tenantId, _locationId, CancellationToken.None)
            .Returns(new CompetitorPreference { City = "Ірпінь", RetailerIds = [] });
        var own = (await service.GetAsync(_tenantId, _locationId, CancellationToken.None)).Data!;
        Assert.False(own.Inherited);
        Assert.True(own.HasPreferences);
        Assert.Equal("Ірпінь", own.City);
        Assert.Empty(own.PriceFilter()!.RetailerIds);
    }

    [Fact]
    public async Task SaveAsync_NormalizesCityAndRetailerSelection()
    {
        var service = ForRole(AppRoles.EnterpriseAdmin);
        var (data, error) = await service.SaveAsync(_tenantId, new SaveCompetitorPreferencesRequest
        {
            City = "  Біла   Церква ",
            RetailerIds = ["варус", "atb", "ATB"],
        }, CancellationToken.None);

        Assert.Null(error);
        Assert.Equal(new[] { "atb", "varus" }, data!.RetailerIds);
        await _preferences.Received(1).UpsertAsync(_tenantId, null, "Біла Церква",
            Arg.Is<IReadOnlyList<string>>(ids => ids.SequenceEqual(new[] { "atb", "varus" })), CancellationToken.None);
    }

    [Fact]
    public async Task SaveAsync_RejectsUnknownRetailerAndUnauthorizedLocations()
    {
        var service = ForRole(AppRoles.StoreManager, _locationId);
        var unassigned = (await service.SaveAsync(_tenantId, new SaveCompetitorPreferencesRequest
        {
            LocationId = Guid.NewGuid(), RetailerIds = ["atb"],
        }, CancellationToken.None)).Error;
        Assert.Equal(CompetitorPreferenceError.LocationNotFound, unassigned);

        var company = (await service.SaveAsync(_tenantId, new SaveCompetitorPreferencesRequest
        {
            RetailerIds = ["atb"],
        }, CancellationToken.None)).Error;
        Assert.Equal(CompetitorPreferenceError.Forbidden, company);

        var unknown = (await service.SaveAsync(_tenantId, new SaveCompetitorPreferencesRequest
        {
            LocationId = _locationId, RetailerIds = ["unknown"],
        }, CancellationToken.None)).Error;
        Assert.Equal(CompetitorPreferenceError.UnknownRetailer, unknown);
        Assert.Empty(_preferences.ReceivedCalls());
    }

    [Fact]
    public async Task GetAsync_RejectsAnotherTenantsLocationEvenForCompanyAdmin()
    {
        var service = ForRole(AppRoles.EnterpriseAdmin);
        _locations.GetByIdAsync(_locationId, CancellationToken.None)
            .Returns(new Location { Id = _locationId, TenantId = Guid.NewGuid() });

        var (data, error) = await service.GetAsync(_tenantId, _locationId, CancellationToken.None);

        Assert.Null(data);
        Assert.Equal(CompetitorPreferenceError.LocationNotFound, error);
        Assert.Empty(_preferences.ReceivedCalls());
    }

    private CompetitorPreferenceService ForRole(string role, params Guid[] assignedLocations)
    {
        _work.GetAsync(CancellationToken.None).Returns(
            new WorkAccessScope(_tenantId, Guid.NewGuid(), role, role == AppRoles.EnterpriseAdmin, assignedLocations,
                new HashSet<string>(), new Dictionary<string, bool>()));
        _locations.GetByIdAsync(_locationId, CancellationToken.None)
            .Returns(new Location { Id = _locationId, TenantId = _tenantId });
        return new(_preferences, _locations, _work);
    }
}
