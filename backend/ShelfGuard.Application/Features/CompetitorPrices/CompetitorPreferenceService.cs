using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Constants;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Application.Features.CompetitorPrices;

public sealed class CompetitorPreferenceService(
    ICompetitorPreferenceRepository preferences,
    ILocationRepository locations,
    IWorkAccessContext workAccess)
{
    private static readonly IReadOnlyList<string> RetailerIds =
        Array.AsReadOnly(CompetitorRetailers.All.Select(retailer => retailer.Id).ToArray());

    public async Task<(CompetitorPreferencesDto? Data, CompetitorPreferenceError? Error)> GetAsync(
        Guid tenantId, Guid? locationId, CancellationToken ct)
    {
        var (access, error) = await GetAccessAsync(tenantId, locationId, ct);
        if (access is null)
            return (null, error);

        var preference = await preferences.GetAsync(tenantId, locationId, ct);
        var inherited = false;
        if (preference is null && locationId.HasValue)
        {
            preference = await preferences.GetAsync(tenantId, null, ct);
            inherited = preference is not null;
        }

        return (ToDto(locationId, preference, inherited, CanEdit(access, locationId)), null);
    }

    public async Task<(CompetitorPreferencesDto? Data, CompetitorPreferenceError? Error)> SaveAsync(
        Guid tenantId, SaveCompetitorPreferencesRequest request, CancellationToken ct)
    {
        var (access, error) = await GetAccessAsync(tenantId, request.LocationId, ct);
        if (access is null)
            return (null, error);
        if (!CanEdit(access, request.LocationId))
            return (null, CompetitorPreferenceError.Forbidden);

        var retailerIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var retailer in request.RetailerIds)
        {
            var id = CompetitorRetailers.ResolveId(retailer);
            if (id is null)
                return (null, CompetitorPreferenceError.UnknownRetailer);
            retailerIds.Add(id);
        }

        var city = CompetitorRetailers.NormalizeCity(request.City);
        var selection = RetailerIds.Where(retailerIds.Contains).ToArray();
        await preferences.UpsertAsync(tenantId, request.LocationId, city, selection, ct);
        return (new(request.LocationId, city, selection, CompetitorRetailers.All, true, false, true), null);
    }

    private async Task<(WorkAccessScope? Access, CompetitorPreferenceError? Error)> GetAccessAsync(
        Guid tenantId, Guid? locationId, CancellationToken ct)
    {
        var access = await workAccess.GetAsync(ct);
        if (access is null || access.TenantId != tenantId || !access.CanStock)
            return (null, CompetitorPreferenceError.Forbidden);

        if (locationId is Guid id)
        {
            if (!access.CanLocation(id))
                return (null, CompetitorPreferenceError.LocationNotFound);

            var location = await locations.GetByIdAsync(id, ct);
            if (location is null || location.TenantId != tenantId || !location.IsActive)
                return (null, CompetitorPreferenceError.LocationNotFound);
        }

        return (access, null);
    }

    private static bool CanEdit(WorkAccessScope access, Guid? locationId) => locationId.HasValue
        ? access.Role is AppRoles.EnterpriseAdmin or AppRoles.NetworkManager or AppRoles.StoreManager
        : access.TenantWide && (access.Role is AppRoles.EnterpriseAdmin or AppRoles.NetworkManager);

    private static CompetitorPreferencesDto ToDto(
        Guid? locationId, CompetitorPreference? preference, bool inherited, bool canEdit) =>
        new(locationId, preference?.City, preference?.RetailerIds ?? RetailerIds,
            CompetitorRetailers.All, preference is not null, inherited, canEdit);
}
