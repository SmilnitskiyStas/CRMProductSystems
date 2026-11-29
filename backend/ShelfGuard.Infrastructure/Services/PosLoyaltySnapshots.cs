using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Configuration;
using ShelfGuard.Application.Features.Pos;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Infrastructure.Services;

/// <summary>Authenticated scoped sale terms; never contains or authorizes a cached balance.</summary>
public sealed class PosLoyaltySnapshots : IPosLoyaltySnapshots, IPosBenefitProofs
{
    public const int MaxPlainBytes = 1024 * 1024;
    public const int MaxTokenLength = 1400000;
    private static readonly byte[] Purpose = Encoding.UTF8.GetBytes("ShelfGuard.POS.LoyaltySnapshot.v1");
    private static readonly byte[] PhysicalCardPurpose = Encoding.UTF8.GetBytes("ShelfGuard.POS.PhysicalCard.v1");
    private static readonly byte[] BenefitPurpose = Encoding.UTF8.GetBytes("ShelfGuard.POS.BenefitCode.v1");
    private static readonly byte[] BenefitPricingPurpose = Encoding.UTF8.GetBytes("ShelfGuard.POS.BenefitPricing.v2");
    private readonly byte[] _key;
    private readonly byte[] _physicalCardKey;
    private readonly byte[] _benefitKey;
    private readonly byte[] _benefitPricingKey;

    public PosLoyaltySnapshots(IConfiguration configuration)
    {
        var secret = configuration["Pos:PriceSnapshotSecret"] ?? configuration["Jwt:Secret"];
        if (string.IsNullOrWhiteSpace(secret) || Encoding.UTF8.GetByteCount(secret) < 32)
            throw new InvalidOperationException("POS loyalty snapshots require a secret of at least 32 bytes.");
        _key = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Purpose);
        _physicalCardKey = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), PhysicalCardPurpose);
        _benefitKey = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), BenefitPurpose);
        _benefitPricingKey = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), BenefitPricingPurpose);
    }

    public IssuedPosLoyaltySnapshot? Issue(Guid tenantId, Guid storeId, Guid registerId, Guid memberId,
        Guid? customerId, PosLoyaltyTerms terms, DateTime issuedAt, PosLoyaltyIdentification? identification = null)
    {
        if (tenantId == Guid.Empty || storeId == Guid.Empty || registerId == Guid.Empty || memberId == Guid.Empty)
            throw new ArgumentException("Offline loyalty scope is required.");
        if (!terms.Valid) return null;
        var expires = issuedAt.AddDays(14);
        var plain = JsonSerializer.SerializeToUtf8Bytes(new PosLoyaltySnapshot(tenantId, storeId,
            registerId, memberId, customerId, terms, issuedAt, expires, identification));
        if (plain.Length > MaxPlainBytes) return null;
        return new(Seal("lo1.", plain, _key, Purpose), expires);
    }

    public IssuedPosLoyaltySnapshot IssuePhysicalCard(Guid tenant, Guid store, Guid register, Guid customer, Guid revision, DateTime at)
    {
        var expires = at.AddDays(14);
        var payload = new PosPhysicalCardSnapshot(tenant, store, register, customer, revision, at, expires);
        return new(Seal("pc1.", JsonSerializer.SerializeToUtf8Bytes(payload), _physicalCardKey, PhysicalCardPurpose), expires);
    }

    private static string Seal(string prefix, byte[] plain, byte[] key, byte[] purpose)
    {
        var nonce = RandomNumberGenerator.GetBytes(12);
        var cipher = new byte[plain.Length];
        var tag = new byte[16];
        using var aes = new AesGcm(key, 16);
        aes.Encrypt(nonce, plain, cipher, tag, purpose);
        return prefix + WebEncoders.Base64UrlEncode(nonce.Concat(tag).Concat(cipher).ToArray());
    }

    string IPosBenefitProofs.Issue(PosBenefitSnapshot snapshot)
    {
        var plain = JsonSerializer.SerializeToUtf8Bytes(snapshot);
        return snapshot.Benefit.RequiresPricing
            ? Seal("bc2.", plain, _benefitPricingKey, BenefitPricingPurpose)
            : Seal("bc1.", plain, _benefitKey, BenefitPurpose);
    }

    PosBenefitIdentity? IPosBenefitProofs.Read(string proof, Guid tenant, Guid store, Guid register, DateTime soldAt)
    {
        var pricing = proof.StartsWith("bc2.", StringComparison.Ordinal);
        var snapshot = pricing
            ? Open<PosBenefitSnapshot>(proof, "bc2.", 4096, _benefitPricingKey, BenefitPricingPurpose)
            : Open<PosBenefitSnapshot>(proof, "bc1.", 4096, _benefitKey, BenefitPurpose);
        return snapshot is not null && snapshot.TenantId == tenant && snapshot.StoreId == store
            && pricing == snapshot.Benefit.RequiresPricing
            && snapshot.RegisterId == register && soldAt >= snapshot.IssuedAt - PosService.MaxFutureSkew
            && (snapshot.StartsAt is null || soldAt >= snapshot.StartsAt) && soldAt < snapshot.ExpiresAt
            ? snapshot.Benefit : null;
    }

    public PosLoyaltySnapshot? Read(string token, Guid tenantId, Guid storeId, Guid registerId, Guid memberId, DateTime soldAt)
    {
        var snapshot = Open<PosLoyaltySnapshot>(token, "lo1.", MaxTokenLength, _key, Purpose);
        return snapshot is not null && snapshot.TenantId == tenantId && snapshot.StoreId == storeId
            && snapshot.RegisterId == registerId && snapshot.MembershipId == memberId && snapshot.Terms.Valid
            && soldAt >= snapshot.IssuedAt - TimeSpan.FromMinutes(5) && soldAt <= snapshot.ExpiresAt
            ? snapshot : null;
    }

    public PosPhysicalCardSnapshot? ReadPhysicalCard(string token, Guid tenant, Guid store, Guid register, Guid customer, DateTime soldAt)
    {
        var snapshot = Open<PosPhysicalCardSnapshot>(token, "pc1.", 1024, _physicalCardKey, PhysicalCardPurpose);
        return snapshot is not null && snapshot.TenantId == tenant && snapshot.StoreId == store
            && snapshot.RegisterId == register && snapshot.CustomerId == customer
            && soldAt >= snapshot.IssuedAt - TimeSpan.FromMinutes(5) && soldAt <= snapshot.ExpiresAt
            ? snapshot : null;
    }

    private static T? Open<T>(string token, string prefix, int limit, byte[] key, byte[] purpose) where T : class
    {
        if (token.Length > limit || !token.StartsWith(prefix, StringComparison.Ordinal)) return null;
        try
        {
            var bytes = WebEncoders.Base64UrlDecode(token[prefix.Length..]);
            if (bytes.Length <= 28 || bytes.Length - 28 > MaxPlainBytes) return null;
            var plain = new byte[bytes.Length - 28];
            using var aes = new AesGcm(key, 16);
            aes.Decrypt(bytes.AsSpan(0, 12), bytes.AsSpan(28), bytes.AsSpan(12, 16), plain, purpose);
            return JsonSerializer.Deserialize<T>(plain);
        }
        catch (Exception ex) when (ex is CryptographicException or FormatException or JsonException or ArgumentException)
        {
            return null;
        }
    }
}
