using Microsoft.EntityFrameworkCore;
using Npgsql;
using ShelfGuard.Application.Features.Pos;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Services;

public sealed class PosBenefitCodes(AppDbContext db, IWorkAccessContext access,
    ICashRegisterRepository registers, IPosBenefitProofs proofs, TimeProvider clock) : IPosBenefitCodes
{
    public const string UniqueCodeIndex = "ux_pos_benefit_codes_tenant_code";
    private const string ScanPrefix = "SGBEN1.";

    public async Task<PosBenefitConfiguration?> ListAsync(CancellationToken ct)
    {
        var scope = await GetManagementScopeAsync(ct);
        if (scope is null) return null;
        var stores = await Stores(scope).OrderBy(x => x.Name)
            .Select(x => new PosBenefitStore(x.Id, x.Name)).ToListAsync(ct);
        var codes = await ManageableCodes(scope).OrderBy(x => x.Name).ThenBy(x => x.Code).ToListAsync(ct);
        return new(codes.Select(Map).ToArray(), stores, scope.TenantWide);
    }

    public async Task<(PosBenefitSettings? Settings, int Status)> SaveAsync(Guid? id, SavePosBenefitCode request,
        CancellationToken ct)
    {
        var scope = await GetManagementScopeAsync(ct);
        if (scope is null) return (null, 403);
        var storeIds = request.StoreIds.Distinct().ToArray();
        if (storeIds.Length == 0 && !scope.TenantWide) return (null, 403);
        if (storeIds.Any(store => !scope.CanLocation(store))) return (null, 403);
        if (request.StartsAt >= request.EndsAt || string.IsNullOrWhiteSpace(request.Name)
            || (request.DiscountPercent is decimal percent && (percent is < 0 or > 100 || decimal.Round(percent, 2) != percent))
            || await Stores(scope).CountAsync(x => storeIds.Contains(x.Id), ct) != storeIds.Length)
            return (null, 400);

        var codes = db.Set<PosBenefitCode>();
        var row = id is Guid key
            ? await ManageableCodes(scope).SingleOrDefaultAsync(x => x.Id == key, ct)
            : new PosBenefitCode { TenantId = scope.TenantId };
        if (row is null) return (null, 404);
        row.Code = request.Code;
        row.Name = request.Name.Trim();
        row.Enabled = request.Enabled;
        row.StartsAt = request.StartsAt?.UtcDateTime;
        row.EndsAt = request.EndsAt?.UtcDateTime;
        row.StoreIds = storeIds;
        row.DiscountPercent = request.DiscountPercent ?? row.DiscountPercent;
        row.StackWithLoyaltyDiscount = request.StackWithLoyaltyDiscount ?? row.StackWithLoyaltyDiscount;
        row.AllowBonusRedemption = request.AllowBonusRedemption ?? row.AllowBonusRedemption;
        row.AllowBonusAccrual = request.AllowBonusAccrual ?? row.AllowBonusAccrual;
        if (id is null) codes.Add(row);
        try
        {
            await db.SaveChangesAsync(ct);
            return (Map(row), id is null ? 201 : 200);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: UniqueCodeIndex })
        {
            return (null, 409);
        }
        catch (DbUpdateConcurrencyException)
        {
            return (null, 409);
        }
    }

    public async Task<(PosBenefitGrant? Grant, int Status)> ResolveAsync(Guid tenant, Guid register, string scan,
        CancellationToken ct, int pricingVersion = 0)
    {
        var explicitCode = scan.StartsWith(ScanPrefix, StringComparison.Ordinal);
        var code = explicitCode ? scan[ScanPrefix.Length..] : scan;
        if (code.Length is < 4 or > 12 || code.Any(c => c is < '0' or > '9')) return (null, 400);
        var terminal = await registers.GetByIdAsync(register, ct);
        if (terminal is null || terminal.TenantId != tenant || terminal.Status != CashRegister.StatusActive)
            return (null, 403);

        var now = clock.GetUtcNow().UtcDateTime;
        var row = await db.Set<PosBenefitCode>().AsNoTracking().SingleOrDefaultAsync(x =>
            x.TenantId == tenant && x.Code == code && x.Enabled
            && (x.StartsAt == null || x.StartsAt <= now) && (x.EndsAt == null || x.EndsAt > now)
            && (x.StoreIds.Length == 0 || x.StoreIds.Contains(terminal.StoreId)), ct);
        if (row is null || (!explicitCode && await db.Set<PhysicalLoyaltyCard>()
            .AnyAsync(x => x.TenantId == tenant && x.Code == code, ct))) return (null, 404);

        var benefit = new PosBenefitIdentity(row.Id, row.Code, row.Name)
        {
            DiscountPercent = row.DiscountPercent,
            StackWithLoyaltyDiscount = row.StackWithLoyaltyDiscount,
            AllowBonusRedemption = row.AllowBonusRedemption,
            AllowBonusAccrual = row.AllowBonusAccrual
        };
        if (pricingVersion < 1 && benefit.RequiresPricing) return (null, 426);

        var expires = now.AddMinutes(15);
        if (row.EndsAt is DateTime end && end < expires) expires = end;
        return (new(benefit, proofs.Issue(new(tenant, terminal.StoreId, register, benefit, now, row.StartsAt, expires)), expires), 200);
    }

    private IQueryable<Location> Stores(WorkAccessScope scope) =>
        db.Locations.Where(x => x.TenantId == scope.TenantId && (scope.TenantWide || scope.LocationIds.Contains(x.Id)));

    private async Task<WorkAccessScope?> GetManagementScopeAsync(CancellationToken ct)
    {
        var scope = await access.GetAsync(ct);
        if (scope is null || scope.TenantWide) return scope;
        var primary = await db.Users.Where(x => x.Id == scope.UserId && x.TenantId == scope.TenantId)
            .Select(x => x.StoreId).SingleOrDefaultAsync(ct);
        return primary is Guid store && !scope.LocationIds.Contains(store)
            ? scope with { LocationIds = [.. scope.LocationIds, store] }
            : scope;
    }

    private IQueryable<PosBenefitCode> ManageableCodes(WorkAccessScope scope)
    {
        var codes = db.Set<PosBenefitCode>().Where(x => x.TenantId == scope.TenantId);
        return scope.TenantWide ? codes : codes.Where(x => x.StoreIds.Length > 0
            && x.StoreIds.All(store => scope.LocationIds.Contains(store)));
    }

    private static PosBenefitSettings Map(PosBenefitCode row) =>
        new(row.Id, row.Code, row.Name, row.Enabled, row.StartsAt, row.EndsAt, row.StoreIds, row.DiscountPercent,
            row.StackWithLoyaltyDiscount, row.AllowBonusRedemption, row.AllowBonusAccrual);
}
