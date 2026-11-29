using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ShelfGuard.Application.Common;
using ShelfGuard.Application.Features.CompetitorPrices;
using ShelfGuard.Application.Services;
using ShelfGuard.Infrastructure.Authorization;

namespace ShelfGuard.Api.Controllers;

[ApiController]
[Route("api/competitor-prices")]
[Authorize(Policy = AppPolicies.CanViewStock)]
[RequireModule("inventory")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class CompetitorPricesController(
    CompetitorPriceService prices, ITenantContext tenant, CompetitorPreferenceService preferences)
    : ControllerBase
{
    [HttpGet("preferences")]
    [ProducesResponseType(typeof(CompetitorPreferencesDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CompetitorPreferencesDto>> GetPreferences(
        [FromQuery] Guid? locationId, CancellationToken cancellationToken)
    {
        if (tenant.TenantId is not Guid tenantId)
            return Forbid();

        var (data, error) = await preferences.GetAsync(tenantId, locationId, cancellationToken);
        return data is null ? PreferenceError(error) : Ok(data);
    }

    [HttpPut("preferences")]
    [Authorize(Policy = AppPolicies.AtLeastStoreManager)]
    [ProducesResponseType(typeof(CompetitorPreferencesDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CompetitorPreferencesDto>> SavePreferences(
        [FromBody] SaveCompetitorPreferencesRequest request, CancellationToken cancellationToken)
    {
        if (tenant.TenantId is not Guid tenantId)
            return Forbid();

        var (data, error) = await preferences.SaveAsync(tenantId, request, cancellationToken);
        return data is null ? PreferenceError(error) : Ok(data);
    }

    [HttpGet]
    [ProducesResponseType(typeof(PagedResult<CompetitorPriceComparisonDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<ActionResult<PagedResult<CompetitorPriceComparisonDto>>> GetPage(
        [FromQuery] CompetitorPricePageRequest request, CancellationToken cancellationToken) =>
        GetPageCore(request, null, cancellationToken);

    [HttpPost("selection")]
    [ProducesResponseType(typeof(PagedResult<CompetitorPriceComparisonDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<ActionResult<PagedResult<CompetitorPriceComparisonDto>>> GetSelection(
        [FromBody] CompetitorPriceSelectionRequest request, CancellationToken cancellationToken) =>
        GetPageCore(request, request.ItemIds, cancellationToken);

    [HttpGet("{itemId:guid}")]
    [ProducesResponseType(typeof(CompetitorPriceComparisonDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CompetitorPriceComparisonDto>> Get(
        Guid itemId,
        CancellationToken cancellationToken,
        [FromQuery] Guid? locationId = null)
    {
        if (tenant.TenantId is not Guid tenantId)
            return Forbid();

        var (data, error) = await preferences.GetAsync(tenantId, locationId, cancellationToken);
        if (data is null)
            return PreferenceError(error);

        var comparison = await prices.GetAsync(tenantId, itemId, cancellationToken, data.PriceFilter());
        return comparison is null ? NotFound() : Ok(comparison);
    }

    private async Task<ActionResult<PagedResult<CompetitorPriceComparisonDto>>> GetPageCore(
        CompetitorPricePageRequest request, IReadOnlyList<Guid>? selectedIds, CancellationToken cancellationToken)
    {
        if (tenant.TenantId is not Guid tenantId)
            return Forbid();

        var (data, error) = await preferences.GetAsync(tenantId, request.LocationId, cancellationToken);
        return data is null
            ? PreferenceError(error)
            : Ok(await prices.GetPageAsync(tenantId, request, selectedIds, cancellationToken, data.PriceFilter()));
    }

    private ActionResult PreferenceError(CompetitorPreferenceError? error) => error switch
    {
        CompetitorPreferenceError.LocationNotFound => NotFound(),
        CompetitorPreferenceError.UnknownRetailer => BadRequest(new { error = "Select supported retailer IDs." }),
        _ => Forbid(),
    };
}
