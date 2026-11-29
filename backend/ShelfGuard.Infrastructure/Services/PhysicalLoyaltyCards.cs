using Microsoft.EntityFrameworkCore;
using Npgsql;
using ShelfGuard.Application.Features.Loyalty;
using ShelfGuard.Application.Features.Pos;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Infrastructure.Data;

namespace ShelfGuard.Infrastructure.Services;

public sealed class PhysicalLoyaltyCards(AppDbContext db, ICashRegisterRepository registers,
    IPosLoyaltySnapshots snapshots, TimeProvider clock) : IPhysicalLoyaltyCards
{
    private IQueryable<PhysicalLoyaltyCard> Cards(Guid tenant) =>
        db.Set<PhysicalLoyaltyCard>().Where(card => card.TenantId == tenant);

    public Task<PhysicalCardSettings?> GetAsync(Guid tenant, Guid customer, CancellationToken ct)
    {
        var cards = Cards(tenant);
        return db.Customers.Where(c => c.TenantId == tenant && c.Id == customer)
            .Select(c => new PhysicalCardSettings(cards
                .Where(card => card.CustomerId == c.Id).Select(card => card.Code).FirstOrDefault()))
            .SingleOrDefaultAsync(ct);
    }

    public async Task<PhysicalCardUpdate> SetAsync(Guid tenant, Guid customer, string? code, CancellationToken ct)
    {
        var normalized = Normalize(code);
        if (code is not null && normalized is null) return new(null, 400);
        if (normalized is null)
        {
            if (!await db.Customers.AnyAsync(c => c.TenantId == tenant && c.Id == customer, ct)) return new(null, 404);
            await Cards(tenant).Where(card => card.CustomerId == customer).ExecuteDeleteAsync(ct);
            return new(new(null), null);
        }

        try
        {
            var changed = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO physical_loyalty_cards AS card ("TenantId", "CustomerId", "RevisionId", "Code")
                SELECT "TenantId", "Id", {Guid.NewGuid()}, {normalized}
                FROM customers WHERE "TenantId" = {tenant} AND "Id" = {customer}
                ON CONFLICT ("TenantId", "CustomerId") DO UPDATE SET
                    "RevisionId" = CASE WHEN card."Code" = EXCLUDED."Code" THEN card."RevisionId" ELSE EXCLUDED."RevisionId" END,
                    "Code" = EXCLUDED."Code"
                """, ct);
            return changed == 0 ? new(null, 404) : new(new(normalized), null);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation &&
            ex.ConstraintName == "ux_physical_loyalty_cards_tenant_code")
        {
            return new(null, 409);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.ForeignKeyViolation &&
            ex.ConstraintName == "FK_physical_loyalty_cards_customers_TenantId_CustomerId")
        {
            return new(null, 404);
        }
    }

    public async Task<PhysicalCardLookup> ResolveAsync(Guid tenant, Guid register, string code, CancellationToken ct)
    {
        var normalized = Normalize(code);
        if (normalized is null) return new(null, 400);
        var cashRegister = await registers.GetByIdAsync(register, ct);
        if (cashRegister is null || cashRegister.TenantId != tenant || cashRegister.Status != CashRegister.StatusActive)
            return new(null, 403);
        var card = await Cards(tenant).Where(card => card.Code == normalized)
            .Select(card => new { card.CustomerId, card.Customer!.Name, card.RevisionId })
            .SingleOrDefaultAsync(ct);
        if (card is null) return new(null, 404);

        var proof = snapshots.IssuePhysicalCard(tenant, cashRegister.StoreId, register, card.CustomerId,
            card.RevisionId, clock.GetUtcNow().UtcDateTime);
        return new(new(card.CustomerId, card.Name, proof.Token, proof.ExpiresAt), null);
    }

    public Task<bool> VerifyAsync(string proof, Guid tenant, Guid store, Guid register, Guid customer, DateTime soldAt, CancellationToken ct)
    {
        var claim = snapshots.ReadPhysicalCard(proof, tenant, store, register, customer, soldAt);
        return claim is null ? Task.FromResult(false) : Cards(tenant)
            .AnyAsync(card => card.CustomerId == customer && card.RevisionId == claim.RevisionId, ct);
    }

    private static string? Normalize(string? code)
    {
        var trimmed = code?.Trim();
        if (trimmed is not { Length: >= 4 and <= 64 } ||
            !trimmed.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'))
            return null;
        return trimmed;
    }
}
