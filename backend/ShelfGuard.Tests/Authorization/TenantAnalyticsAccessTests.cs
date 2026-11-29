using NSubstitute;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Constants;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Infrastructure.Authorization;
using Xunit;

namespace ShelfGuard.Tests.Authorization;

public sealed class TenantAnalyticsAccessTests
{
    private readonly IWorkAccessContext _work = Substitute.For<IWorkAccessContext>();
    private readonly ITenantRepository _tenants = Substitute.For<ITenantRepository>();
    private readonly Tenant _tenant = Tenant.Create("Tenant", "tenant");

    public TenantAnalyticsAccessTests() =>
        _tenants.GetByIdAsync(_tenant.Id, Arg.Any<CancellationToken>()).Returns(_tenant);

    [Fact]
    public async Task ProductionOnly_DeniesOtherReportsEvenWithManagerRoleAndEnabledModules()
    {
        _tenant.UpdateModules(["production", "analytics", "pos", "marketing_analytics", "mobile_app"]);
        SetScope(AppRoles.EnterpriseAdmin, [AnalyticsDirections.Production]);
        var access = new TenantAnalyticsAccess(_work, _tenants);

        foreach (var report in Enum.GetValues<AnalyticsReport>())
            Assert.Equal(report == AnalyticsReport.Production, await access.CanReadAsync(report, default));
    }

    [Fact]
    public async Task Inherit_UsesEachReportModule_AndExplicitEmptyListRevokesAccessOnNextRequest()
    {
        _tenant.UpdateModules(["production", "pos", "marketing_analytics"]);
        SetScope(AppRoles.StoreManager, null);
        var access = new TenantAnalyticsAccess(_work, _tenants);

        Assert.True(await access.CanReadAsync(AnalyticsReport.Production, default));
        Assert.True(await access.CanReadAsync(AnalyticsReport.Rfm, default));
        Assert.True(await access.CanReadAsync(AnalyticsReport.RegisterStats, default));
        Assert.False(await access.CanReadAsync(AnalyticsReport.Inventory, default));
        Assert.False(await access.CanReadAsync(AnalyticsReport.Pos, default));

        SetScope(AppRoles.StoreManager, []);
        Assert.False(await new TenantAnalyticsAccess(_work, _tenants).CanReadAsync(AnalyticsReport.Production, default));
    }

    [Fact]
    public async Task MobileDirection_RequiresReadOrManageCapability_IndependentOfGeneralAnalytics()
    {
        _tenant.UpdateModules(["mobile_app"]);
        SetScope(AppRoles.Staff, [AnalyticsDirections.MobileApp], TenantRoleCapabilities.AnalyticsView);
        Assert.False(await new TenantAnalyticsAccess(_work, _tenants).CanReadAsync(AnalyticsReport.MobileApp, default));

        SetScope(AppRoles.Staff, [AnalyticsDirections.MobileApp], TenantRoleCapabilities.ConsumerAppAnalyticsView);
        var access = new TenantAnalyticsAccess(_work, _tenants);
        Assert.True(await access.CanReadAsync(AnalyticsReport.MobileApp, default));
        Assert.False(await access.CanReadAsync(AnalyticsReport.Rfm, default));
    }

    private void SetScope(string role, string[]? directions, params string[] capabilities) =>
        _work.GetAsync(Arg.Any<CancellationToken>()).Returns(new WorkAccessScope(
            _tenant.Id, Guid.NewGuid(), role, false, [], capabilities.ToHashSet(), new Dictionary<string, bool>())
        {
            AnalyticsDirections = directions,
        });
}
