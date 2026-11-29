using System.Security.Claims;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Constants;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Infrastructure.Authorization;

public enum AnalyticsReport
{
    Inventory,
    Pos,
    RegisterStats,
    Production,
    MobileApp,
    Rfm,
    PriceSegments,
    AudienceBuilder,
    PostCampaign,
    ProductTrend,
    BonusMovement,
}

public sealed class TenantAnalyticsAccess(IWorkAccessContext workAccess, ITenantRepository tenants)
{
    private Task<WorkAccessScope?>? _scope;
    private Task<Tenant?>? _tenant;

    public Task<WorkAccessScope?> GetScopeAsync(CancellationToken ct) =>
        _scope ??= workAccess.GetAsync(ct);

    public async Task<bool> CanReadAsync(AnalyticsReport report, CancellationToken ct, ClaimsPrincipal? caller = null)
    {
        var scope = await GetScopeAsync(ct);
        if (scope is null)
        {
            // The platform provider's existing global reports use a tenant-less session.
            return caller?.IsInRole(AppRoles.Provider) == true && !caller.HasClaim(claim => claim.Type == "tenant_id") &&
                report is AnalyticsReport.Inventory or AnalyticsReport.Pos or AnalyticsReport.ProductTrend;
        }

        var (direction, module) = ReportScope(report);
        if (scope.AnalyticsDirections is not null && !scope.AnalyticsDirections.Contains(direction))
            return false;

        if (!HasReportPermission(scope, report)) return false;
        if (module is null) return true;

        var tenant = await (_tenant ??= tenants.GetByIdAsync(scope.TenantId, ct));
        return tenant?.HasModule(module) == true;
    }

    internal static bool HasReportPermission(WorkAccessScope scope, AnalyticsReport report) => report switch
    {
        AnalyticsReport.Inventory or AnalyticsReport.Pos or AnalyticsReport.ProductTrend =>
            AppPolicies.CanViewAnalyticsRoles.Contains(scope.Role) ||
            scope.Capabilities.Contains(TenantRoleCapabilities.AnalyticsView),
        AnalyticsReport.RegisterStats => AppPolicies.AtLeastStoreManagerRoles.Contains(scope.Role),
        AnalyticsReport.Production => scope.Has(TenantRoleCapabilities.ProductionView),
        AnalyticsReport.MobileApp => AppPolicies.AtLeastEnterpriseAdminRoles.Contains(scope.Role) ||
            scope.Capabilities.Contains(TenantRoleCapabilities.ConsumerAppManage) ||
            scope.Capabilities.Contains(TenantRoleCapabilities.ConsumerAppAnalyticsView),
        AnalyticsReport.Rfm or AnalyticsReport.PriceSegments or AnalyticsReport.AudienceBuilder or AnalyticsReport.PostCampaign or AnalyticsReport.BonusMovement =>
            AppPolicies.CanViewAnalyticsRoles.Contains(scope.Role) ||
            scope.Capabilities.Contains(TenantRoleCapabilities.MarketingAnalyticsView),
        _ => false,
    };

    private static (string Direction, string? Module) ReportScope(AnalyticsReport report) => report switch
    {
        AnalyticsReport.Inventory => (AnalyticsDirections.Inventory, "analytics"),
        AnalyticsReport.Pos => (AnalyticsDirections.Sales, "analytics"),
        AnalyticsReport.ProductTrend => (AnalyticsDirections.Sales, null),
        AnalyticsReport.RegisterStats => (AnalyticsDirections.Sales, "pos"),
        AnalyticsReport.Production => (AnalyticsDirections.Production, "production"),
        AnalyticsReport.MobileApp => (AnalyticsDirections.MobileApp, "mobile_app"),
        AnalyticsReport.Rfm or AnalyticsReport.PriceSegments or AnalyticsReport.AudienceBuilder or AnalyticsReport.PostCampaign or AnalyticsReport.BonusMovement =>
            (AnalyticsDirections.Marketing, "marketing_analytics"),
        _ => throw new ArgumentOutOfRangeException(nameof(report)),
    };
}
