using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using NSubstitute;
using ShelfGuard.Application.Features.Pos;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Infrastructure.Data;
using ShelfGuard.Infrastructure.Services;
using Xunit;

namespace ShelfGuard.Tests.Infrastructure;

public sealed class PosBenefitSettingsTests
{
    [Fact]
    public async Task Pricing_rules_are_signed_and_require_a_compatible_cashier()
    {
        var tenant = Guid.NewGuid();
        var store = Guid.NewGuid();
        var register = new CashRegister { TenantId = tenant, StoreId = store };
        typeof(CashRegister).GetProperty(nameof(CashRegister.Status))!.SetValue(register, CashRegister.StatusActive);
        var registers = Substitute.For<ICashRegisterRepository>();
        registers.GetByIdAsync(register.Id, Arg.Any<CancellationToken>()).Returns(register);
        var access = Substitute.For<IWorkAccessContext>();
        access.GetAsync(Arg.Any<CancellationToken>()).Returns(new WorkAccessScope(
            tenant, Guid.NewGuid(), "enterprise_admin", true, [], new HashSet<string>(), new Dictionary<string, bool>()));
        IPosBenefitProofs proofs = new PosLoyaltySnapshots(new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Jwt:Secret"] = "synthetic-benefit-pricing-test-0000" })
            .Build());
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var settings = new PosBenefitCodes(db, access, registers, proofs, TimeProvider.System);
        var ct = CancellationToken.None;
        var baseline = new SavePosBenefitCode("054455", "Benefit", true, null, null, []);
        var (created, createdStatus) = await settings.SaveAsync(null, baseline, ct);
        Assert.Equal(201, createdStatus);
        var (legacyGrant, legacyStatus) = await settings.ResolveAsync(tenant, register.Id, baseline.Code, ct);
        Assert.Equal(200, legacyStatus);
        Assert.StartsWith("bc1.", legacyGrant!.Proof);

        var configured = baseline with
        {
            DiscountPercent = 15.25m, StackWithLoyaltyDiscount = true, AllowBonusRedemption = false, AllowBonusAccrual = false,
        };
        Assert.Equal(200, (await settings.SaveAsync(created!.Id, configured, ct)).Status);
        Assert.Equal(200, (await settings.SaveAsync(created.Id, baseline with { Name = "Renamed by older admin" }, ct)).Status);
        Assert.Equal(426, (await settings.ResolveAsync(tenant, register.Id, baseline.Code, ct)).Status);

        var (grant, status) = await settings.ResolveAsync(tenant, register.Id, baseline.Code, ct, pricingVersion: 1);
        Assert.Equal(200, status);
        Assert.StartsWith("bc2.", grant!.Proof);
        var soldAt = grant.ExpiresAt.AddMinutes(-1);
        Assert.Null(proofs.Read("bc1." + grant.Proof[4..], tenant, store, register.Id, soldAt));
        var signed = proofs.Read(grant.Proof, tenant, store, register.Id, soldAt);
        Assert.Equal(grant.Benefit, signed);
        Assert.Equal(15.25m, signed!.DiscountPercent);
        Assert.True(signed.StackWithLoyaltyDiscount);
        Assert.False(signed.AllowBonusRedemption);
        Assert.False(signed.AllowBonusAccrual);
        Assert.Equal(400, (await settings.SaveAsync(created.Id, configured with { DiscountPercent = 0.001m }, ct)).Status);
    }

    [Fact]
    public void Identity_from_an_earlier_proof_preserves_existing_prices_and_bonus_permissions()
    {
        var oldPayload = JsonSerializer.Serialize(new { Id = Guid.NewGuid(), Code = "54455", Name = "Benefit" });
        var identity = JsonSerializer.Deserialize<PosBenefitIdentity>(oldPayload)!;

        Assert.Equal(0m, identity.DiscountPercent);
        Assert.False(identity.StackWithLoyaltyDiscount);
        Assert.True(identity.AllowBonusAccrual);
        Assert.True(identity.AllowBonusRedemption);
    }
}
