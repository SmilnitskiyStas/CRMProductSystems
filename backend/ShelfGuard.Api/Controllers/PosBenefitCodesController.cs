using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ShelfGuard.Application.Features.Pos;
using ShelfGuard.Infrastructure.Authorization;

namespace ShelfGuard.Api.Controllers;

[ApiController]
[RequireModule("pos")]
public sealed class PosBenefitCodesController(IPosBenefitCodes codes) : ControllerBase
{
    [HttpGet("api/pos-benefit-codes")]
    [Authorize(Policy = AppPolicies.AtLeastStoreManager)]
    public async Task<IActionResult> List(CancellationToken ct) =>
        await codes.ListAsync(ct) is { } configuration ? Ok(configuration) : Forbid();

    [HttpPost("api/pos-benefit-codes")]
    [Authorize(Policy = AppPolicies.AtLeastStoreManager)]
    public Task<IActionResult> Create(SavePosBenefitCode request, CancellationToken ct) => Save(null, request, ct);

    [HttpPut("api/pos-benefit-codes/{id:guid}")]
    [Authorize(Policy = AppPolicies.AtLeastStoreManager)]
    public Task<IActionResult> Update(Guid id, SavePosBenefitCode request, CancellationToken ct) => Save(id, request, ct);

    [HttpPost("api/pos/benefit-codes/resolve")]
    [Authorize(Policy = AppPolicies.CanAccessPos)]
    [AllowOperatorToken]
    public async Task<IActionResult> Resolve(ResolveBenefitCode request, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirst("tenant_id")?.Value, out var tenant) ||
            !Guid.TryParse(User.FindFirst("register_id")?.Value, out var register))
            return Forbid();
        var (grant, status) = await codes.ResolveAsync(tenant, register, request.Code.Trim(), ct, request.PricingVersion);
        if (status == 426) return StatusCode(status, new { error = "Оновіть касу, щоб застосовувати правила пільг." });
        return grant is null ? StatusCode(status) : Ok(grant);
    }

    public sealed record ResolveBenefitCode(
        [System.ComponentModel.DataAnnotations.Required, System.ComponentModel.DataAnnotations.StringLength(32)] string Code,
        int PricingVersion = 0);

    private async Task<IActionResult> Save(Guid? id, SavePosBenefitCode request, CancellationToken ct)
    {
        var (settings, status) = await codes.SaveAsync(id, request, ct);
        return settings is not null ? StatusCode(status, settings) : StatusCode(status, new
        {
            error = status switch
            {
                409 => "The benefit code is in use or changed concurrently.",
                400 => "Choose a valid period, stores and discount percentage.",
                404 => "Benefit code not found.",
                _ => "The selected stores are outside your access scope."
            }
        });
    }
}
