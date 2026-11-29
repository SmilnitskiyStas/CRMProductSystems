using System.Globalization;
using ShelfGuard.Application.Features.Promotions;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Application.Features.Events;

/// <summary>Publishes calendar prices through the standard POS promotion and sync pipeline.</summary>
public sealed class EventPriceRules(
    IPromotionRuleRepository rules,
    ITenantRepository tenants,
    ILocationRepository locations,
    IUserLocationRepository userLocations)
{
    public const string StoreScopeError = "Event prices must be managed within your assigned stores.";
    public const string PosModuleError = "The POS module must be enabled to schedule event prices.";

    internal Task<T> InTransactionAsync<T>(Func<Task<T>> work, CancellationToken ct) =>
        rules.ExecuteInTransactionAsync(work, ct);

    internal async Task<(IReadOnlyList<string> Definitions, string? Error)> PrepareAsync(
        Guid tenantId,
        PromotionRuleCaller? caller,
        Guid[]? previousStores,
        Guid[]? targetStores,
        DateOnly startsAt,
        DateOnly endsAt,
        bool isRecurring,
        IReadOnlyDictionary<Guid, decimal> prices,
        bool hadPrices,
        CancellationToken ct,
        IReadOnlyDictionary<Guid, List<EventStorePrice>>? groupedPrices = null)
    {
        var hasPrices = prices.Count > 0 || groupedPrices is { Count: > 0 };
        if (!hadPrices && !hasPrices) return ([], null);
        if (caller is null || caller.TenantId != tenantId) return ([], StoreScopeError);

        var allowed = await PromotionRuleService.ResolveStoreScopeAsync(caller, userLocations, ct);
        if (allowed is not null &&
            ((hadPrices && !InScope(previousStores, allowed)) || (hasPrices && !InScope(targetStores, allowed))))
            return ([], StoreScopeError);
        if (!hasPrices) return ([], null);
        if (isRecurring) return ([], "Event prices require a one-time event with fixed dates.");
        if (startsAt.Year < 2 || endsAt.Year >= 9999)
            return ([], "Event dates are outside the supported pricing range.");
        if ((await tenants.GetByIdAsync(tenantId, ct))?.HasModule("pos") != true)
            return ([], PosModuleError);

        var stores = (await locations.GetAllAsync(ct))
            .Where(store => store.TenantId == tenantId && (targetStores is null || targetStores.Contains(store.Id)))
            .ToArray();
        if (stores.Length == 0 || (targetStores is not null && stores.Length != targetStores.Length))
            return ([], "Select valid stores for the event prices.");
        var eligibleStores = stores.Select(store => store.Id).ToHashSet();
        var assignments = prices.Select(pair => (ItemId: pair.Key, Price: pair.Value, StoreIds: eligibleStores))
            .Concat((groupedPrices ?? new Dictionary<Guid, List<EventStorePrice>>()).SelectMany(pair =>
                pair.Value.Select(group => (ItemId: pair.Key, group.Price, StoreIds: group.StoreIds.ToHashSet()))))
            .ToArray();
        if (assignments.Any(row => !row.StoreIds.IsSubsetOf(eligibleStores)))
            return ([], "Every price group must use stores covered by this event.");

        var definitions = new List<string>();
        foreach (var zone in stores.GroupBy(store => StoreTimeZones.Resolve(store.TimeZone)
                     ?? StoreTimeZones.Resolve(StoreTimeZones.Default) ?? TimeZoneInfo.Utc))
        {
            var from = StartOfDayUtc(startsAt, zone.Key);
            var to = StartOfDayUtc(endsAt.AddDays(1), zone.Key);
            var zoneStores = zone.Select(store => store.Id).OrderBy(id => id).ToArray();
            var groups = assignments
                .Select(row => (row.ItemId, row.Price, Stores: zoneStores.Where(row.StoreIds.Contains).ToArray()))
                .Where(row => row.Stores.Length > 0)
                .GroupBy(row => (row.Price, Stores: string.Join(",", row.Stores)));
            foreach (var group in groups)
            {
                definitions.Add(PromotionDefinitionJson.Serialize(new PromotionDefinition
                {
                    Type = PromotionRuleTypes.FixedPrice,
                    Targets = new PromotionTargets { ItemIds = group.Select(row => row.ItemId).Distinct().OrderBy(id => id).ToList() },
                    Scope = new PromotionScope { StoreIds = group.First().Stores.ToList(), ValidFrom = from, ValidTo = to },
                    Params = new PromotionParams
                    {
                        Price = decimal.Parse(group.Key.Price.ToString("0.00", CultureInfo.InvariantCulture), CultureInfo.InvariantCulture),
                    },
                }));
            }
        }
        return (definitions, null);
    }

    internal async Task PublishAsync(
        DemandEvent ev, IReadOnlyList<string> definitions, Guid? userId, CancellationToken ct)
    {
        var current = await rules.GetEventRulesAsync(ev.TenantId, ev.Id, ct);
        var versions = (await rules.GetVersionsByIdsAsync(
                current.Where(rule => rule.PublishedVersionId.HasValue).Select(rule => rule.PublishedVersionId!.Value), ct))
            .ToDictionary(version => version.Id);

        var remaining = definitions.ToHashSet(StringComparer.Ordinal);
        var name = ev.Name.Length <= 200 ? ev.Name : ev.Name[..200];
        foreach (var rule in current)
        {
            // PostgreSQL jsonb can reorder members and rewrite whitespace. Compare the canonical form.
            var definition = rule.PublishedVersionId is { } id && versions.TryGetValue(id, out var version)
                ? PromotionDefinitionJson.TryParse(version.DefinitionJson)
                : null;
            if (definition is null || !remaining.Remove(PromotionDefinitionJson.Serialize(definition)))
                rule.Status = PromotionRule.StatusArchived;
            else if (rule.Name == name)
                continue;
            else
                rule.Name = name;
            rule.UpdatedAt = DateTime.UtcNow;
        }

        if (remaining.Count == 0) return;
        var created = new List<(PromotionRule Rule, PromotionRuleVersion Version)>();
        foreach (var definition in remaining)
        {
            var rule = new PromotionRule
            {
                TenantId = ev.TenantId, DemandEventId = ev.Id, Name = name, CreatedBy = userId
            };
            await rules.AddRuleAsync(rule, ct);
            created.Add((rule, PromotionRuleVersion.Create(ev.TenantId, rule.Id, 1, definition, userId)));
        }
        await rules.SaveChangesAsync(ct);
        foreach (var (_, version) in created)
            await rules.AddVersionAsync(version, ct);
        await rules.SaveChangesAsync(ct);
        foreach (var (rule, version) in created)
        {
            rule.CurrentVersionId = version.Id;
            rule.PublishedVersionId = version.Id;
            rule.Status = PromotionRule.StatusPublished;
        }
    }

    private static bool InScope(Guid[]? stores, HashSet<Guid> allowed) =>
        stores is { Length: > 0 } && stores.All(allowed.Contains);

    private static DateTimeOffset StartOfDayUtc(DateOnly date, TimeZoneInfo zone)
    {
        var local = date.ToDateTime(TimeOnly.MinValue);
        while (zone.IsInvalidTime(local))
            local = local.AddMinutes(1);
        var offset = zone.IsAmbiguousTime(local) ? zone.GetAmbiguousTimeOffsets(local).Max() : zone.GetUtcOffset(local);
        return new DateTimeOffset(local, offset).ToUniversalTime();
    }
}
