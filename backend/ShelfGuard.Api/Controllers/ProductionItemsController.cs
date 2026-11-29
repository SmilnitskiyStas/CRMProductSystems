using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ShelfGuard.Application.Features.Production;
using ShelfGuard.Infrastructure.Authorization;

namespace ShelfGuard.Api.Controllers;

[ApiController]
[Route("api/production/items")]
[Authorize(Policy = AppPolicies.ProductionView)]
[RequireModule("production")]
public sealed class ProductionItemsController(IProductionItemSearch search) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] string purpose = "output", [FromQuery] string? q = null,
        [FromQuery] Guid? selectedId = null, CancellationToken ct = default)
    {
        if (purpose is not ("output" or "ingredient")) return BadRequest(new { error = "Unknown item purpose." });
        return Ok(await search.SearchAsync(purpose == "output", q, selectedId, ct));
    }
}
