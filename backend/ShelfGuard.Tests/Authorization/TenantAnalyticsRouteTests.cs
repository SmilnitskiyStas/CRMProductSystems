using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Mvc.ApplicationParts;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using NSubstitute;
using ShelfGuard.Api.Controllers;
using ShelfGuard.Api.Infrastructure;
using ShelfGuard.Application.Features.Analytics;
using ShelfGuard.Application.Features.Analytics.Dtos;
using ShelfGuard.Application.Features.Analytics.PromoNoSales;
using ShelfGuard.Application.Features.Banners;
using ShelfGuard.Application.Features.Banners.Dtos;
using ShelfGuard.Application.Features.MarketingAnalytics;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Constants;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Infrastructure.Authorization;
using ShelfGuard.Infrastructure.Services;
using Xunit;

namespace ShelfGuard.Tests.Authorization;

public sealed class TenantAnalyticsRouteTests
{
    [Fact]
    public async Task ReportListAndDirectRequestsFollowLiveDirections_AndMobileReadCannotManageContent()
    {
        var tenant = Tenant.Create("Analytics test", "analytics-test");
        tenant.UpdateModules(["analytics", "production", "mobile_app", "marketing_analytics", "pos"]);
        var userId = Guid.NewGuid();
        var work = Substitute.For<IWorkAccessContext>();
        var current = MakeScope(AppRoles.StoreManager, [AnalyticsDirections.Production]);
        work.GetAsync(Arg.Any<CancellationToken>()).Returns(_ => current);
        var tenants = Substitute.For<ITenantRepository>();
        tenants.GetByIdAsync(tenant.Id, Arg.Any<CancellationToken>()).Returns(tenant);
        var tenantContext = Substitute.For<ITenantContext>();
        tenantContext.TenantId.Returns(tenant.Id);
        var banners = Substitute.For<IBannerService>();
        banners.GetAllAsync(tenant.Id, Arg.Any<BannerListQuery>(), Arg.Any<CancellationToken>())
            .Returns(Array.Empty<BannerDto>());
        var validator = Substitute.For<IAccessSessionValidator>();
        validator.IsValidAsync(Arg.Any<ClaimsPrincipal>(), Arg.Any<CancellationToken>()).Returns(true);

        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Jwt:Secret"] = "SYNTHETIC-ANALYTICS-ROUTE-KEY-000000000000000000000000",
            ["Jwt:Issuer"] = "analytics-test",
            ["Jwt:Audience"] = "analytics-test",
        }).Build();
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel().UseUrls("http://127.0.0.1:0");
        builder.Services.AddControllers().AddApplicationPart(typeof(AnalyticsAccessController).Assembly)
            .ConfigureApplicationPartManager(manager => manager.FeatureProviders.Add(new ReportsOnly()));
        builder.Services.AddSingleton(work);
        builder.Services.AddSingleton(tenants);
        builder.Services.AddSingleton(tenantContext);
        builder.Services.AddSingleton(banners);
        builder.Services.AddSingleton(validator);
        builder.Services.AddSingleton(TimeProvider.System);
        var analytics = Substitute.For<IAnalyticsService>();
        analytics.GetPosCustomerCoverageAsync(Arg.Any<Guid?>(), Arg.Any<Guid[]?>(), Arg.Any<DateOnly>(),
            Arg.Any<DateOnly>(), Arg.Any<CancellationToken>()).Returns(Array.Empty<PosCustomerCoverageRowDto>());
        analytics.GetPosLoyaltySalesAsync(Arg.Any<Guid?>(), Arg.Any<Guid[]?>(), Arg.Any<DateOnly>(),
            Arg.Any<DateOnly>(), Arg.Any<CancellationToken>()).Returns(Array.Empty<PosLoyaltySalesRowDto>());
        builder.Services.AddSingleton(analytics);
        builder.Services.AddSingleton(Substitute.For<IPromoNoSalesService>());
        builder.Services.AddSingleton(Substitute.For<IMarketingAnalyticsService>());
        builder.Services.AddScoped<TenantAnalyticsAccess>();
        builder.Services.AddApiSecurity(config);

        await using var app = builder.Build();
        app.UseRouting();
        app.UseApiSecurity();
        app.MapControllers();
        await app.StartAsync();
        using var client = new HttpClient
        {
            BaseAddress = new Uri(app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single()),
        };
        var jwt = new JwtService(config);
        SetToken(AppRoles.StoreManager);

        Assert.Equal(new[] { "Production" }, await client.GetFromJsonAsync<string[]>("/api/analytics/access"));
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/analytics/pos/summary")).StatusCode);
        const string coverageUrl = "/api/analytics/pos/customer-coverage?from=2026-09-01&to=2026-09-30";
        const string loyaltySalesUrl = "/api/analytics/pos/loyalty-sales?from=2026-09-01&to=2026-09-30";
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(coverageUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(loyaltySalesUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/banners/analytics-content")).StatusCode);
        using var export = await client.PostAsJsonAsync("/api/marketing-analytics/exports/store-migration",
            new { from = "2026-11-01", to = "2026-11-10", unmaskPii = false });
        Assert.Equal(HttpStatusCode.Forbidden, export.StatusCode);

        var allowedStore = Guid.NewGuid();
        current = MakeScope(AppRoles.StoreManager, [AnalyticsDirections.Sales]) with { LocationIds = [allowedStore] };
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(coverageUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"{coverageUrl}&store_id={Guid.NewGuid()}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(loyaltySalesUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"{loyaltySalesUrl}&store_id={Guid.NewGuid()}")).StatusCode);
        await analytics.Received(1).GetPosCustomerCoverageAsync(tenant.Id,
            Arg.Is<Guid[]?>(ids => ids != null && ids.SequenceEqual(new[] { allowedStore })), new DateOnly(2026, 9, 1),
            new DateOnly(2026, 9, 30), Arg.Any<CancellationToken>());
        await analytics.Received(1).GetPosCustomerCoverageAsync(tenant.Id,
            Arg.Is<Guid[]?>(ids => ids != null && ids.Length == 0), new DateOnly(2026, 9, 1),
            new DateOnly(2026, 9, 30), Arg.Any<CancellationToken>());
        await analytics.Received(1).GetPosLoyaltySalesAsync(tenant.Id,
            Arg.Is<Guid[]?>(ids => ids != null && ids.SequenceEqual(new[] { allowedStore })), new DateOnly(2026, 9, 1),
            new DateOnly(2026, 9, 30), Arg.Any<CancellationToken>());
        await analytics.Received(1).GetPosLoyaltySalesAsync(tenant.Id,
            Arg.Is<Guid[]?>(ids => ids != null && ids.Length == 0), new DateOnly(2026, 9, 1),
            new DateOnly(2026, 9, 30), Arg.Any<CancellationToken>());

        current = MakeScope(AppRoles.StoreManager, []);
        Assert.Empty((await client.GetFromJsonAsync<string[]>("/api/analytics/access"))!);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(loyaltySalesUrl)).StatusCode);

        current = MakeScope(AppRoles.Staff, [AnalyticsDirections.MobileApp], TenantRoleCapabilities.ConsumerAppAnalyticsView);
        SetToken(AppRoles.Staff);
        Assert.Equal(new[] { "MobileApp" }, await client.GetFromJsonAsync<string[]>("/api/analytics/access"));
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/banners/analytics-content")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/banners")).StatusCode);

        WorkAccessScope MakeScope(string role, string[] directions, params string[] capabilities) =>
            new(tenant.Id, userId, role, false, [], capabilities.ToHashSet(), new Dictionary<string, bool>())
            {
                AnalyticsDirections = directions,
            };

        void SetToken(string role) => client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", jwt.GenerateAccessToken(userId, "test@example.test", role,
                tenant.Id, null, sessionId: Guid.NewGuid(), mfaVerifiedAt: DateTime.UtcNow));
    }

    private sealed class ReportsOnly : IApplicationFeatureProvider<ControllerFeature>
    {
        public void PopulateFeature(IEnumerable<ApplicationPart> parts, ControllerFeature feature)
        {
            Type[] controllers =
            [
                typeof(AnalyticsAccessController), typeof(AnalyticsController),
                typeof(BannersController), typeof(MarketingAnalyticsController),
            ];
            foreach (var controller in feature.Controllers.ToArray())
                if (!controllers.Contains(controller.AsType())) feature.Controllers.Remove(controller);
        }
    }
}
