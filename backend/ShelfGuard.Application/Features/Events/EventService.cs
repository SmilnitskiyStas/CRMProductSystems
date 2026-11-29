using System.Text.Json;
using ShelfGuard.Application.Features.Events.Dtos;
using ShelfGuard.Application.Features.Pricing;
using ShelfGuard.Application.Features.Promotions;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;

namespace ShelfGuard.Application.Features.Events;

public sealed class EventService : IEventService
{
    private static readonly HashSet<string> ValidEventTypes =
        ["holiday", "promo", "local_event", "season_start", "custom"];
    private static readonly HashSet<string> ValidScopes = ["network", "store", "stores"];
    private static readonly HashSet<string> ValidCoefScopes = ["category", "segment", "product"];

    private readonly IEventRepository _repo;
    private readonly IItemRepository _items;
    private readonly EventPriceRules? _priceRules;
    private readonly IStockRepository? _stock;
    private readonly StoreRetailPrices? _storePrices;

    public EventService(IEventRepository repo, IItemRepository items, EventPriceRules? priceRules = null,
        IStockRepository? stock = null, StoreRetailPrices? storePrices = null)
    {
        _repo = repo;
        _items = items;
        _priceRules = priceRules;
        _stock = stock;
        _storePrices = storePrices;
    }

    public async Task<List<DemandEventDto>> GetAsync(
        DateOnly? from, DateOnly? to, Guid[]? storeIds, CancellationToken ct = default)
    {
        var events = await _repo.GetAsync(from, to, storeIds, ct);
        return events.Select(ToDto).ToList();
    }

    public async Task<(DemandEventDto? Event, string? Error)> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var ev = await _repo.GetByIdAsync(id, ct);
        return ev is null ? (null, "Event not found.") : (ToDto(ev), null);
    }

    public Task<(DemandEventDto? Event, string? Error)> CreateAsync(
        Guid tenantId, Guid? createdBy, UpsertEventRequest request, CancellationToken ct = default,
        PromotionRuleCaller? caller = null) =>
        InWriteTransactionAsync(() => CreateCoreAsync(tenantId, createdBy, request, caller, ct), ct);

    private async Task<(DemandEventDto? Event, string? Error)> CreateCoreAsync(
        Guid tenantId, Guid? createdBy, UpsertEventRequest request, PromotionRuleCaller? caller, CancellationToken ct)
    {
        var error = Validate(request);
        if (error is not null) return (null, error);
        error = await ValidateProductChangesAsync(request.ProductChanges, tenantId, [], ct);
        if (error is not null) return (null, error);
        var (definitions, priceError) = await PreparePricesAsync(tenantId, null, request, caller, ct);
        if (priceError is not null) return (null, priceError);

        var ev = new DemandEvent
        {
            TenantId = tenantId,
            Name = request.Name.Trim(),
            EventType = request.EventType,
            Scope = request.Scope,
            StoreId = request.Scope == "store" ? request.StoreId : null,
            StartsAt = request.StartsAt,
            EndsAt = request.EndsAt,
            IsRecurring = request.IsRecurring,
            Notes = request.Notes,
            CreatedBy = createdBy,
        };

        await _repo.AddAsync(ev, ct);
        await ApplyProductChangesAsync(ev, request.ProductChanges, ct);
        await _repo.ReplaceStoresForEventAsync(
            ev.Id, request.Scope == "stores" ? request.StoreIds ?? [] : [], ct);
        if (definitions.Count > 0)
            await _priceRules!.PublishAsync(ev, definitions, createdBy, ct);
        await _repo.SaveChangesAsync(ct);
        return (ToDto(ev), null);
    }

    public Task<(DemandEventDto? Event, string? Error)> UpdateAsync(
        Guid id, UpsertEventRequest request, CancellationToken ct = default, PromotionRuleCaller? caller = null) =>
        InWriteTransactionAsync(() => UpdateCoreAsync(id, request, caller, ct), ct);

    private async Task<(DemandEventDto? Event, string? Error)> UpdateCoreAsync(
        Guid id, UpsertEventRequest request, PromotionRuleCaller? caller, CancellationToken ct)
    {
        if (_priceRules is not null) await _repo.LockForUpdateAsync(id, ct);
        var ev = await _repo.GetByIdAsync(id, ct);
        if (ev is null) return (null, "Event not found.");
        return await UpdateLoadedAsync(ev, request, caller, ct);
    }

    public Task<(DemandEventDto? Event, string? Error)> SetStockPriceAsync(
        Guid id, Guid stockId, decimal? price, PromotionRuleCaller caller, CancellationToken ct = default,
        List<EventStorePrice>? storePrices = null) =>
        InWriteTransactionAsync(() => SetStockPriceCoreAsync(id, stockId, price, storePrices, caller, ct), ct);

    private async Task<(DemandEventDto? Event, string? Error)> SetStockPriceCoreAsync(
        Guid id, Guid stockId, decimal? price, List<EventStorePrice>? storePrices, PromotionRuleCaller caller, CancellationToken ct)
    {
        if (_priceRules is null) return (null, EventPriceRules.PosModuleError);
        if (price.HasValue == (storePrices is not null)) return (null, "Provide either a promotional price or store price groups.");
        await _repo.LockForUpdateAsync(id, ct);
        var ev = await _repo.GetByIdAsync(id, ct);
        if (ev is null || ev.TenantId != caller.TenantId) return (null, "Event not found.");
        var batch = _stock is null ? null : await _stock.GetByIdAsync(stockId, ct);
        if (batch is null || batch.TenantId != caller.TenantId) return (null, "Stock batch not found.");

        var stores = ev.Stores.Select(store => store.StoreId).ToList();
        var scope = PriceStoreIds(ev.Scope, ev.StoreId, stores);
        if (scope is not null && !scope.Contains(batch.StoreId))
            return (null, "The event does not include this store.");
        var timeZone = StoreTimeZones.Resolve(batch.Store?.TimeZone) ?? StoreTimeZones.Resolve(StoreTimeZones.Default) ?? TimeZoneInfo.Utc;
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, timeZone));
        if (!ev.IsRecurring && ev.EndsAt < today)
            return (null, "This event has already ended.");

        var coefficient = ev.Coefficients.FirstOrDefault(c => c.ScopeType == "product" && c.ScopeId == batch.ProductId);
        if (storePrices is { Count: 0 } && coefficient is null)
            return (ToDto(ev), null);
        var request = new UpsertEventRequest(ev.Name, ev.EventType, ev.Scope, ev.StoreId, stores, ev.StartsAt, ev.EndsAt,
            ev.IsRecurring, ev.Notes, [new(batch.ProductId, coefficient?.Coefficient ?? 1m, price, StorePrices: storePrices)]);
        return await UpdateLoadedAsync(ev, request, caller, ct, batch.StoreId);
    }

    private async Task<(DemandEventDto? Event, string? Error)> UpdateLoadedAsync(
        DemandEvent ev, UpsertEventRequest request, PromotionRuleCaller? caller, CancellationToken ct, Guid? priceStoreId = null)
    {
        var error = Validate(request);
        if (error is not null) return (null, error);
        error = await ValidateProductChangesAsync(request.ProductChanges, ev.TenantId, ev.Coefficients, ct, priceStoreId);
        if (error is not null) return (null, error);
        var hadPrices = ev.Coefficients.Any(HasPrice);
        var (definitions, priceError) = await PreparePricesAsync(ev.TenantId, ev, request, caller, ct);
        if (priceError is not null) return (null, priceError);

        ev.Name = request.Name.Trim();
        ev.EventType = request.EventType;
        ev.Scope = request.Scope;
        ev.StoreId = request.Scope == "store" ? request.StoreId : null;
        ev.StartsAt = request.StartsAt;
        ev.EndsAt = request.EndsAt;
        ev.IsRecurring = request.IsRecurring;
        ev.Notes = request.Notes;

        await ApplyProductChangesAsync(ev, request.ProductChanges, ct, priceOnly: priceStoreId.HasValue);
        var storeIds = request.Scope == "stores" ? request.StoreIds ?? [] : [];
        if (!ev.Stores.Select(store => store.StoreId).ToHashSet().SetEquals(storeIds))
            await _repo.ReplaceStoresForEventAsync(ev.Id, storeIds, ct);
        if (hadPrices || definitions.Count > 0)
            await _priceRules!.PublishAsync(ev, definitions, caller?.UserId, ct);
        await _repo.SaveChangesAsync(ct);
        return (ToDto(ev), null);
    }

    private async Task<string?> ValidateProductChangesAsync(
        List<EventProductChange>? changes, Guid tenantId,
        ICollection<DemandEventCoefficient> existing, CancellationToken ct, Guid? priceStoreId = null)
    {
        var seen = new HashSet<Guid>();
        foreach (var change in changes ?? [])
        {
            if (change.ProductId == Guid.Empty || !seen.Add(change.ProductId))
                return "Each product must have a unique, valid ID.";
            if (change.Coefficient is < 0.01m or > 10m)
                return "Coefficient must be between 0.01 and 10.";
            if (change.StorePrices is { } groups)
            {
                if (change.Coefficient is null || change.ClearPromoPrice || change.PromoPrice.HasValue)
                    return "Store prices require a linked product and replace its common price.";
                var stores = new HashSet<Guid>();
                foreach (var group in groups)
                {
                    if (group is null) return "Every store group requires a price and stores.";
                    if (!ValidPrice(group.Price)) return "Enter a promotional price of at least 0.01 with up to two decimal places.";
                    if (group.StoreIds is not { Length: > 0 } || group.StoreIds.Any(id => id == Guid.Empty || !stores.Add(id)))
                        return "Select stores for every group and assign each store only once.";
                }
                if (groups.Count > 0)
                {
                    var product = await _items.GetByIdAsync(change.ProductId, ct);
                    if (product is null || product.TenantId != tenantId || !product.IsActive) return "Product not found.";
                    continue;
                }
            }
            if (change.PromoPrice is { } price)
            {
                if (change.Coefficient is null || change.ClearPromoPrice)
                    return "A promotional price requires a linked product.";
                if (!ValidPrice(price))
                    return "Enter a promotional price of at least 0.01 with up to two decimal places.";
                var item = await _items.GetByIdAsync(change.ProductId, ct);
                if (item is null || item.TenantId != tenantId || !item.IsActive)
                    return "Product not found.";
                var retailPrice = item.PriceRetail;
                if (priceStoreId is { } storeId && _storePrices is not null)
                {
                    var prices = await _storePrices.ReadAsync(tenantId, storeId, DateTime.UtcNow, [item], ct);
                    retailPrice = prices.GetValueOrDefault(item.Id);
                }
                if (priceStoreId.HasValue && retailPrice is null)
                    return "The retail price is unavailable for this store.";
                if (retailPrice is { } regular && price >= regular)
                    return $"The promotional price for '{item.Name}' must be lower than its retail price.";
                continue;
            }
            if (change.Coefficient is not null &&
                !existing.Any(c => c.ScopeType == "product" && c.ScopeId == change.ProductId) &&
                (await _items.GetByIdAsync(change.ProductId, ct))?.TenantId != tenantId)
                return "Product not found.";
        }
        return null;
    }

    private async Task ApplyProductChangesAsync(
        DemandEvent ev, List<EventProductChange>? changes, CancellationToken ct, bool priceOnly = false)
    {
        foreach (var change in changes ?? [])
        {
            var matches = ev.Coefficients.Where(c => c.ScopeType == "product" && c.ScopeId == change.ProductId).ToArray();
            if (change.Coefficient is not { } coefficient)
            {
                foreach (var match in matches)
                {
                    _repo.RemoveCoefficient(match);
                    ev.Coefficients.Remove(match);
                }
            }
            else if (matches.Length > 0)
            {
                foreach (var match in matches)
                {
                    if (!priceOnly)
                    {
                        match.Coefficient = coefficient;
                        match.Source = "manual";
                    }
                    if (change.ClearPromoPrice || change.PromoPrice.HasValue || change.StorePrices is not null)
                    {
                        match.PromoPrice = change.PromoPrice;
                        match.StorePricesJson = SerializeStorePrices(change.StorePrices);
                    }
                }
            }
            else
            {
                var added = new DemandEventCoefficient
                {
                    EventId = ev.Id,
                    ScopeType = "product",
                    ScopeId = change.ProductId,
                    Coefficient = coefficient,
                    PromoPrice = change.PromoPrice,
                    StorePricesJson = SerializeStorePrices(change.StorePrices),
                };
                await _repo.AddCoefficientAsync(added, ct);
                if (!ev.Coefficients.Contains(added)) ev.Coefficients.Add(added);
            }
        }
    }

    public Task<string?> DeleteAsync(Guid id, CancellationToken ct = default, PromotionRuleCaller? caller = null) =>
        InWriteTransactionAsync(() => DeleteCoreAsync(id, caller, ct), ct);

    private async Task<string?> DeleteCoreAsync(Guid id, PromotionRuleCaller? caller, CancellationToken ct)
    {
        if (_priceRules is not null) await _repo.LockForUpdateAsync(id, ct);
        var ev = await _repo.GetByIdAsync(id, ct);
        if (ev is null) return "Event not found.";

        if (ev.Coefficients.Any(HasPrice))
        {
            if (_priceRules is null) return EventPriceRules.PosModuleError;
            var previousStores = PriceStoreIds(ev.Scope, ev.StoreId, ev.Stores.Select(s => s.StoreId));
            var (_, error) = await _priceRules.PrepareAsync(ev.TenantId, caller, previousStores, null,
                ev.StartsAt, ev.EndsAt, ev.IsRecurring, new Dictionary<Guid, decimal>(), true, ct);
            if (error is not null) return error;
            await _priceRules.PublishAsync(ev, [], caller?.UserId, ct);
        }
        _repo.Remove(ev);
        await _repo.SaveChangesAsync(ct);
        return null;
    }

    public async Task<(EventCoefficientDto? Coefficient, string? Error)> AddCoefficientAsync(
        Guid eventId, CreateCoefficientRequest request, CancellationToken ct = default)
    {
        var ev = await _repo.GetByIdAsync(eventId, ct);
        if (ev is null) return (null, "Event not found.");

        if (!ValidCoefScopes.Contains(request.ScopeType))
            return (null, "ScopeType must be category, segment or product.");
        if (request.Coefficient is <= 0 or > 10)
            return (null, "Coefficient must be between 0.01 and 10.");

        var coef = new DemandEventCoefficient
        {
            EventId = eventId,
            ScopeType = request.ScopeType,
            ScopeId = request.ScopeId,
            Coefficient = request.Coefficient,
            Source = "manual",
        };

        await _repo.AddCoefficientAsync(coef, ct);
        await _repo.SaveChangesAsync(ct);
        return (ToCoefDto(coef), null);
    }

    public async Task<(EventCoefficientDto? Coefficient, string? Error)> UpdateCoefficientAsync(
        Guid eventId, Guid coefId, UpdateCoefficientRequest request, CancellationToken ct = default)
    {
        var coef = await _repo.GetCoefficientAsync(coefId, ct);
        if (coef is null || coef.EventId != eventId)
            return (null, "Coefficient not found.");
        if (request.Coefficient is <= 0 or > 10)
            return (null, "Coefficient must be between 0.01 and 10.");

        coef.Coefficient = request.Coefficient;
        coef.Source = "manual";
        await _repo.SaveChangesAsync(ct);
        return (ToCoefDto(coef), null);
    }

    public Task<string?> RemoveCoefficientAsync(Guid eventId, Guid coefId, CancellationToken ct = default) =>
        InWriteTransactionAsync(() => RemoveCoefficientCoreAsync(eventId, coefId, ct), ct);

    private async Task<string?> RemoveCoefficientCoreAsync(Guid eventId, Guid coefId, CancellationToken ct)
    {
        if (_priceRules is not null) await _repo.LockForUpdateAsync(eventId, ct);
        var coef = await _repo.GetCoefficientAsync(coefId, ct);
        if (coef is null || coef.EventId != eventId)
            return "Coefficient not found.";
        if (HasPrice(coef))
            return "Remove this product from the event settings to cancel its promotional price.";

        _repo.RemoveCoefficient(coef);
        await _repo.SaveChangesAsync(ct);
        return null;
    }

    public async Task<(SeedDefaultsResult? Result, string? Error)> SeedDefaultsAsync(
        Guid tenantId, CancellationToken ct = default)
    {
        // Idempotency: skip when tenant already has holidays.
        if (await _repo.CountByNameAndTypeAsync(tenantId, "holiday", ct) > 0)
            return (new SeedDefaultsResult(0, 0), null);

        var year = DateTime.UtcNow.Year;
        int events = 0, coefs = 0;

        foreach (var (name, starts, ends, coefficients) in DefaultHolidays.All(year))
        {
            var ev = new DemandEvent
            {
                TenantId = tenantId,
                Name = name,
                EventType = "holiday",
                Scope = "network",
                StartsAt = starts,
                EndsAt = ends,
                IsRecurring = true,
                Notes = "Стандартне свято (створено автоматично, коефіцієнти редагуються)",
            };
            await _repo.AddAsync(ev, ct);
            events++;

            foreach (var (categoryName, k) in coefficients)
            {
                // Category links are resolved by name later via UI; seeded as category-scope
                // placeholders with null ScopeId documented in Notes for the manager.
                await _repo.AddCoefficientAsync(new DemandEventCoefficient
                {
                    EventId = ev.Id,
                    ScopeType = "category",
                    ScopeId = null,
                    Coefficient = k,
                    Source = "manual",
                }, ct);
                coefs++;
                _ = categoryName;
            }
        }

        await _repo.SaveChangesAsync(ct);
        return (new SeedDefaultsResult(events, coefs), null);
    }

    // ── helpers ────────────────────────────────────────────────────────────

    private Task<T> InWriteTransactionAsync<T>(Func<Task<T>> work, CancellationToken ct) =>
        _priceRules is null ? work() : _priceRules.InTransactionAsync(work, ct);

    private Task<(IReadOnlyList<string> Definitions, string? Error)> PreparePricesAsync(
        Guid tenantId, DemandEvent? ev, UpsertEventRequest request, PromotionRuleCaller? caller, CancellationToken ct)
    {
        var prices = new Dictionary<Guid, decimal>();
        var grouped = new Dictionary<Guid, List<EventStorePrice>>();
        foreach (var coefficient in ev?.Coefficients ?? [])
        {
            if (coefficient.ScopeType != "product" || coefficient.ScopeId is not { } productId) continue;
            if (ReadStorePrices(coefficient) is { Count: > 0 } configured) grouped.TryAdd(productId, configured);
            else if (coefficient.PromoPrice is { } price) prices.TryAdd(productId, price);
        }
        var hadPrices = prices.Count > 0 || grouped.Count > 0;
        foreach (var change in request.ProductChanges ?? [])
        {
            if (change.Coefficient.HasValue && !change.ClearPromoPrice && !change.PromoPrice.HasValue && change.StorePrices is null) continue;
            prices.Remove(change.ProductId);
            grouped.Remove(change.ProductId);
            if (change.Coefficient is null || change.ClearPromoPrice) continue;
            if (change.PromoPrice is { } price) prices[change.ProductId] = price;
            if (change.StorePrices is { Count: > 0 } configured) grouped[change.ProductId] = configured;
        }

        if (!hadPrices && prices.Count == 0 && grouped.Count == 0)
            return Task.FromResult<(IReadOnlyList<string>, string?)>(([], null));
        if (_priceRules is null)
            return Task.FromResult<(IReadOnlyList<string>, string?)>(([], EventPriceRules.PosModuleError));

        var previousStores = ev is null ? null : PriceStoreIds(ev.Scope, ev.StoreId, ev.Stores.Select(s => s.StoreId));
        var targetStores = PriceStoreIds(request.Scope, request.StoreId, request.StoreIds ?? []);
        return _priceRules.PrepareAsync(tenantId, caller, previousStores, targetStores, request.StartsAt, request.EndsAt,
            request.IsRecurring, prices, hadPrices, ct, grouped);
    }

    private static Guid[]? PriceStoreIds(string scope, Guid? storeId, IEnumerable<Guid> storeIds) => scope switch
    {
        "network" => null,
        "store" => storeId is { } id ? [id] : [],
        _ => storeIds.Distinct().ToArray(),
    };

    private static string? Validate(UpsertEventRequest r)
    {
        if (string.IsNullOrWhiteSpace(r.Name)) return "Name is required.";
        if (!ValidEventTypes.Contains(r.EventType))
            return "EventType must be holiday, promo, local_event, season_start or custom.";
        if (!ValidScopes.Contains(r.Scope)) return "Scope must be network, store or stores.";
        if (r.Scope == "store" && r.StoreId is null) return "StoreId is required for store scope.";
        if (r.Scope == "stores" && (r.StoreIds is null || r.StoreIds.Count == 0))
            return "StoreIds is required for stores scope.";
        if (!r.IsRecurring && r.EndsAt < r.StartsAt) return "EndsAt must not be before StartsAt.";
        return null;
    }

    private static DemandEventDto ToDto(DemandEvent e) => new(
        e.Id, e.Name, e.EventType, e.Scope, e.StoreId,
        e.Stores.Select(s => s.StoreId).ToList(),
        e.StartsAt.ToString("yyyy-MM-dd"), e.EndsAt.ToString("yyyy-MM-dd"),
        e.IsRecurring, e.Notes,
        e.Coefficients.Select(ToCoefDto).ToList());

    private static EventCoefficientDto ToCoefDto(DemandEventCoefficient c) =>
        new(c.Id, c.ScopeType, c.ScopeId, c.Coefficient, c.Source, c.PromoPrice, ReadStorePrices(c));

    private static bool ValidPrice(decimal price) =>
        price >= PromotionEngine.MinPromoPrice && price < 10_000_000_000_000_000m && price == Math.Round(price, 2);

    private static bool HasPrice(DemandEventCoefficient coefficient) =>
        coefficient.PromoPrice.HasValue || coefficient.StorePricesJson is not null;

    private static List<EventStorePrice>? ReadStorePrices(DemandEventCoefficient coefficient) =>
        coefficient.StorePricesJson is { } json ? JsonSerializer.Deserialize<List<EventStorePrice>>(json) : null;

    private static string? SerializeStorePrices(List<EventStorePrice>? groups) =>
        groups is { Count: > 0 } ? JsonSerializer.Serialize(groups) : null;
}

/// <summary>Default Ukrainian holiday calendar with v2-spec §4 coefficients.</summary>
internal static class DefaultHolidays
{
    internal static IEnumerable<(string Name, DateOnly Starts, DateOnly Ends,
        (string Category, decimal K)[] Coefficients)> All(int year)
    {
        yield return ("Новий рік",
            new DateOnly(year, 12, 25), new DateOnly(year, 1, 2),
            [("Алкоголь", 2.5m), ("Кондитерські", 3.0m), ("Молочні", 1.2m), ("М'ясо", 1.8m)]);

        yield return ("Великдень",
            // Movable feast — window set for the seed year; manager adjusts annually.
            new DateOnly(year, 4, 5), new DateOnly(year, 4, 13),
            [("Борошно, яйця, масло", 3.5m), ("М'ясо", 2.0m), ("Кондитерські", 2.5m)]);

        yield return ("8 березня",
            new DateOnly(year, 3, 6), new DateOnly(year, 3, 8),
            [("Кондитерські", 2.0m), ("Алкоголь", 1.5m)]);

        yield return ("Початок школи",
            new DateOnly(year, 8, 25), new DateOnly(year, 9, 10),
            [("Канцелярія", 5.0m), ("Продукти (ланч)", 1.3m)]);

        yield return ("День Незалежності",
            new DateOnly(year, 8, 23), new DateOnly(year, 8, 24),
            [("Алкоголь", 1.4m), ("М'ясо", 1.6m)]);
    }
}
