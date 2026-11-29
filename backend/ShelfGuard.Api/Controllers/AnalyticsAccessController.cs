using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ShelfGuard.Infrastructure.Authorization;

namespace ShelfGuard.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/analytics/access")]
public sealed class AnalyticsAccessController(TenantAnalyticsAccess access) : ControllerBase
{
    [HttpGet]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        var reports = new List<string>();
        foreach (var report in Enum.GetValues<AnalyticsReport>())
        {
            if (await access.CanReadAsync(report, ct, User))
                reports.Add(report.ToString());
        }

        return Ok(reports);
    }
}
