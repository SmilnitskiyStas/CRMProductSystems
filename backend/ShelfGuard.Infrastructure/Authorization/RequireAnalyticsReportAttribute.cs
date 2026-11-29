using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.DependencyInjection;

namespace ShelfGuard.Infrastructure.Authorization;

[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class RequireAnalyticsReportAttribute(AnalyticsReport report) : Attribute, IFilterFactory
{
    public bool IsReusable => false;

    public IFilterMetadata CreateInstance(IServiceProvider serviceProvider) =>
        new AnalyticsReportFilter(report, serviceProvider.GetRequiredService<TenantAnalyticsAccess>());

    private sealed class AnalyticsReportFilter(AnalyticsReport report, TenantAnalyticsAccess access) : IAsyncActionFilter
    {
        public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
        {
            var ct = context.HttpContext.RequestAborted;
            if (!await access.CanReadAsync(report, ct, context.HttpContext.User))
            {
                context.Result = new ForbidResult();
                return;
            }

            var scope = await access.GetScopeAsync(ct);
            if (scope is null)
            {
                await next();
                return;
            }

            // Keep the existing margin and PII policies, using the current template for capability checks.
            var principal = context.HttpContext.User.Clone();
            foreach (var identity in principal.Identities)
            foreach (var claim in identity.FindAll("capabilities").ToArray())
                identity.RemoveClaim(claim);
            if (scope.Capabilities.Count > 0 && principal.Identity is ClaimsIdentity identityWithRole)
                identityWithRole.AddClaim(new Claim("capabilities", string.Join(",", scope.Capabilities)));
            context.HttpContext.User = principal;

            if (report == AnalyticsReport.MobileApp && !scope.TenantWide &&
                context.ActionDescriptor.Parameters.Any(parameter => parameter.Name == "storeIds"))
            {
                context.ActionArguments.TryGetValue("storeIds", out var input);
                var requested = input as Guid[];
                var stores = requested is { Length: > 0 }
                    ? requested.Intersect(scope.LocationIds).ToArray()
                    : scope.LocationIds;
                // Mobile metrics use an empty collection to mean every store.
                context.ActionArguments["storeIds"] = stores.Length == 0 ? new[] { Guid.Empty } : stores;
            }

            await next();
        }
    }
}
