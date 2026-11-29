using ShelfGuard.Application.Services;

namespace ShelfGuard.Api.Controllers;

internal sealed record AnalyticsContentItem(Guid Id, string Title, string Status, IReadOnlyCollection<Guid> LocationIds);

internal static class AnalyticsContentScope
{
    public static bool CanReadAnalyticsContent(this WorkAccessScope scope, IReadOnlyCollection<Guid> locations) =>
        scope.TenantWide || (scope.LocationIds.Length > 0 && (locations.Count == 0 || locations.Any(scope.CanLocation)));

    public static IReadOnlyCollection<Guid> AnalyticsContentLocations(this WorkAccessScope scope, IReadOnlyCollection<Guid> locations) =>
        scope.TenantWide ? locations : locations.Where(scope.CanLocation).ToArray();
}
