using NSubstitute;
using ShelfGuard.Application.Features.Events;
using ShelfGuard.Application.Features.Events.Dtos;
using ShelfGuard.Application.Features.Pricing;
using ShelfGuard.Application.Features.Promotions;
using ShelfGuard.Domain.Constants;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using Xunit;

namespace ShelfGuard.Tests.Events;

public sealed class EventPriceRulesTests
{
    private readonly Tenant _tenant = Tenant.Create("Retail", "retail");
    private readonly ILocationRepository _locations = Substitute.For<ILocationRepository>();
    private readonly IUserLocationRepository _access = Substitute.For<IUserLocationRepository>();
    private readonly IPromotionRuleRepository _rules = Substitute.For<IPromotionRuleRepository>();
    private readonly List<PromotionRule> _published = [];
    private readonly List<PromotionRuleVersion> _versions = [];
    private readonly Location _store;
    private readonly PromotionRuleCaller _admin;
    private readonly EventPriceRules _sut;

    public EventPriceRulesTests()
    {
        _tenant.UpdateModules(["pos"]);
        _store = new Location { TenantId = _tenant.Id, TimeZone = "Europe/Kyiv" };
        _admin = new PromotionRuleCaller(_tenant.Id, Guid.NewGuid(), AppRoles.EnterpriseAdmin, null);
        var tenants = Substitute.For<ITenantRepository>();
        tenants.GetByIdAsync(_tenant.Id, Arg.Any<CancellationToken>()).Returns(_tenant);
        _locations.GetAllAsync(Arg.Any<CancellationToken>()).Returns(new List<Location> { _store });
        _rules.GetEventRulesAsync(_tenant.Id, Arg.Any<Guid>(), Arg.Any<CancellationToken>())
            .Returns(call => _published.Where(rule => rule.DemandEventId == call.ArgAt<Guid>(1)
                && rule.Status == PromotionRule.StatusPublished).ToArray());
        _rules.GetVersionsByIdsAsync(Arg.Any<IEnumerable<Guid>>(), Arg.Any<CancellationToken>())
            .Returns(call => _versions.Where(version => call.Arg<IEnumerable<Guid>>().Contains(version.Id)).ToArray());
        _rules.When(repo => repo.AddRuleAsync(Arg.Any<PromotionRule>(), Arg.Any<CancellationToken>()))
            .Do(call => _published.Add(call.Arg<PromotionRule>()));
        _rules.When(repo => repo.AddVersionAsync(Arg.Any<PromotionRuleVersion>(), Arg.Any<CancellationToken>()))
            .Do(call => _versions.Add(call.Arg<PromotionRuleVersion>()));
        _rules.ExecuteInTransactionAsync(Arg.Any<Func<Task<(DemandEventDto?, string?)>>>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<Func<Task<(DemandEventDto?, string?)>>>()());
        _sut = new EventPriceRules(_rules, tenants, _locations, _access);
    }

    [Fact]
    public async Task ScheduledPriceUsesStoreLocalDatesIncludingTheDayOfADaylightSavingChange()
    {
        var day = new DateOnly(2026, 3, 29);
        var otherStore = new Location { TenantId = _tenant.Id, TimeZone = "Europe/Warsaw" };
        _locations.GetAllAsync(Arg.Any<CancellationToken>()).Returns(new List<Location> { _store, otherStore });
        var product = Guid.NewGuid();
        var (definitions, error) = await _sut.PrepareAsync(_tenant.Id, _admin, null, [_store.Id, otherStore.Id],
            day, day, false, new Dictionary<Guid, decimal> { [product] = 39.50m }, false, default);

        Assert.Null(error);
        Assert.Equal(2, definitions.Count);
        var rules = definitions.Select(json => new PromotionRuleInput(
            Guid.NewGuid(), Guid.NewGuid(), "Event", DateTimeOffset.UnixEpoch, PromotionDefinitionJson.TryParse(json)!)).ToArray();

        decimal Price(Guid storeId, DateTimeOffset time, Guid? item = null) =>
            PromotionEngine.Evaluate([new(item ?? product, null, 50m, 1m)], rules, new(storeId, time))
                .Lines.Single().Segments.Single().UnitPrice;

        var start = new DateTimeOffset(2026, 3, 28, 22, 0, 0, TimeSpan.Zero);
        var end = new DateTimeOffset(2026, 3, 29, 21, 0, 0, TimeSpan.Zero);
        Assert.Equal(50m, Price(_store.Id, start.AddSeconds(-1)));
        Assert.Equal(39.50m, Price(_store.Id, start));
        Assert.Equal(39.50m, Price(_store.Id, end.AddSeconds(-1)));
        Assert.Equal(50m, Price(_store.Id, end));
        Assert.Equal(50m, Price(otherStore.Id, start));
        Assert.Equal(39.50m, Price(otherStore.Id, end));
        Assert.Equal(50m, Price(Guid.NewGuid(), start));
        Assert.Equal(50m, Price(_store.Id, start, Guid.NewGuid()));
    }

    [Fact]
    public async Task StoreGroupsScheduleDifferentPricesForTheSameItem()
    {
        var second = new Location { TenantId = _tenant.Id, TimeZone = _store.TimeZone };
        var third = new Location { TenantId = _tenant.Id, TimeZone = _store.TimeZone };
        var uncovered = new Location { TenantId = _tenant.Id, TimeZone = _store.TimeZone };
        _locations.GetAllAsync(Arg.Any<CancellationToken>()).Returns(new List<Location> { _store, second, third, uncovered });
        var item = Guid.NewGuid();
        var date = new DateOnly(2026, 12, 1);
        var (definitions, error) = await _sut.PrepareAsync(_tenant.Id, _admin, null, null,
            date, date, false, new Dictionary<Guid, decimal>(), false, default,
            new Dictionary<Guid, List<EventStorePrice>> { [item] = [new(39m, [_store.Id, second.Id]), new(43m, [third.Id])] });
        Assert.Null(error);
        Assert.Equal(2, definitions.Count);
        var rules = definitions.Select(json => new PromotionRuleInput(Guid.NewGuid(), Guid.NewGuid(),
            "Event", DateTimeOffset.UnixEpoch, PromotionDefinitionJson.TryParse(json)!)).ToArray();
        decimal Checkout(Guid store) => PromotionEngine.Evaluate([new(item, null, 50m, 1m)], rules,
            new(store, new DateTimeOffset(2026, 12, 1, 12, 0, 0, TimeSpan.Zero))).Lines[0].Segments[0].UnitPrice;
        Assert.Equal(39m, Checkout(_store.Id));
        Assert.Equal(39m, Checkout(second.Id));
        Assert.Equal(43m, Checkout(third.Id));
        Assert.Equal(50m, Checkout(uncovered.Id));
    }

    [Fact]
    public async Task StoreManagerCannotMoveOrClearPricingOutsideTheirExistingScope()
    {
        var caller = _admin with { Role = AppRoles.StoreManager, StoreId = _store.Id };
        var day = new DateOnly(2026, 12, 1);
        _access.GetLocationIdsForUserAsync(_tenant.Id, caller.UserId, Arg.Any<CancellationToken>()).Returns([]);

        var (definitions, error) = await _sut.PrepareAsync(_tenant.Id, caller, [Guid.NewGuid()], [_store.Id],
            day, day, false, new Dictionary<Guid, decimal>(), true, default);

        Assert.Empty(definitions);
        Assert.Equal(EventPriceRules.StoreScopeError, error);
    }

    [Fact]
    public async Task SaveAndClearPricePublishesAndArchivesRulesWhilePreservingSaleHistory()
    {
        var repository = Substitute.For<IEventRepository>();
        var catalog = Substitute.For<IItemRepository>();
        var item = new Item { TenantId = _tenant.Id, PriceRetail = 50m };
        catalog.GetByIdAsync(item.Id, Arg.Any<CancellationToken>()).Returns(item);
        var service = new EventService(repository, catalog, _sut);
        DemandEvent? entity = null;
        repository.When(repo => repo.AddAsync(Arg.Any<DemandEvent>(), Arg.Any<CancellationToken>()))
            .Do(call => entity = call.Arg<DemandEvent>());

        var day = new DateOnly(2026, 12, 1);
        var request = new UpsertEventRequest("Event", "promo", "network", null, [], day, day, false, null,
            [new(item.Id, 1.5m, 39.50m)]);
        var (created, error) = await service.CreateAsync(_tenant.Id, _admin.UserId, request, caller: _admin);
        Assert.Null(error);
        Assert.Equal(39.50m, Assert.Single(created!.Coefficients).PromoPrice);
        var original = Assert.Single(_published);
        Assert.Equal(PromotionRule.StatusPublished, original.Status);
        var originalVersion = Assert.Single(_versions);
        Assert.Equal(originalVersion.Id, original.PublishedVersionId);
        repository.GetByIdAsync(created.Id, Arg.Any<CancellationToken>()).Returns(entity);

        // An older caller can still update just the demand coefficient.
        var (updated, updateError) = await service.UpdateAsync(created.Id,
            request with { ProductChanges = [new(item.Id, 2m)] }, caller: _admin);
        Assert.Null(updateError);
        Assert.Equal(39.50m, Assert.Single(updated!.Coefficients).PromoPrice);
        Assert.Single(_published);

        var (repriced, repriceError) = await service.UpdateAsync(created.Id,
            request with { ProductChanges = [new(item.Id, 2m, 34.90m)] }, caller: _admin);
        Assert.Null(repriceError);
        Assert.Equal(34.90m, Assert.Single(repriced!.Coefficients).PromoPrice);
        Assert.Equal(PromotionRule.StatusArchived, original.Status);
        var replacement = Assert.Single(_published, rule => rule.Status == PromotionRule.StatusPublished);
        Assert.Equal(34.90m, PromotionDefinitionJson.TryParse(_versions.Single(v => v.Id == replacement.PublishedVersionId).DefinitionJson)?.Params.Price);

        var (cleared, clearError) = await service.UpdateAsync(created.Id,
            request with { ProductChanges = [new(item.Id, 2m, ClearPromoPrice: true)] }, caller: _admin);
        Assert.Null(clearError);
        Assert.Null(Assert.Single(cleared!.Coefficients).PromoPrice);
        Assert.Equal(PromotionRule.StatusArchived, original.Status);
        Assert.Equal(originalVersion.Id, original.PublishedVersionId);
        Assert.Equal(PromotionRule.StatusArchived, replacement.Status);
        Assert.Equal(2, _versions.Count);
    }

    [Fact]
    public async Task StockActionAddsProductUsingItsStorePriceAndKeepsExistingDemandSettings()
    {
        var repository = Substitute.For<IEventRepository>();
        var catalog = Substitute.For<IItemRepository>();
        var stock = Substitute.For<IStockRepository>();
        var resolver = Substitute.For<IPosBasePriceResolver>();
        var item = new Item { TenantId = _tenant.Id, PriceRetail = 50m };
        var batch = new ProductStock { TenantId = _tenant.Id, ProductId = item.Id, StoreId = _store.Id, Store = _store };
        var day = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(2));
        var ev = new DemandEvent
        {
            TenantId = _tenant.Id, Name = "Event", Notes = "Keep", Scope = "store", StoreId = _store.Id, StartsAt = day, EndsAt = day,
        };
        var other = new DemandEventCoefficient { EventId = ev.Id, ScopeType = "product", ScopeId = Guid.NewGuid(), Coefficient = 2m };
        ev.Coefficients.Add(other);
        repository.GetByIdAsync(ev.Id, Arg.Any<CancellationToken>()).Returns(ev);
        catalog.GetByIdAsync(item.Id, Arg.Any<CancellationToken>()).Returns(item);
        stock.GetByIdAsync(batch.Id, Arg.Any<CancellationToken>()).Returns(batch);
        resolver.IsEnabled(_tenant.Id, _store.Id).Returns(true);
        resolver.ResolveAvailableAsync(_tenant.Id, _store.Id, Arg.Any<DateTime>(), Arg.Any<IReadOnlyList<PosBasePriceItem>>(),
                Arg.Any<CancellationToken>())
            .Returns(new Dictionary<Guid, PosBasePriceDecision>
            {
                [item.Id] = new(item.Id, "test", "planned_price_list", 60m, 20m,
                    null, null, null, null, DateTime.UtcNow, null),
            });
        var service = new EventService(repository, catalog, _sut, stock, new StoreRetailPrices(resolver));

        var (updated, error) = await service.SetStockPriceAsync(ev.Id, batch.Id, 55m, _admin);

        Assert.Null(error);
        Assert.Equal("Keep", updated!.Notes);
        var product = Assert.Single(updated.Coefficients, row => row.ScopeId == item.Id);
        Assert.Equal(1m, product.Coefficient);
        Assert.Equal(55m, product.PromoPrice);
        Assert.Contains(updated.Coefficients, row => row.Id == other.Id && row.Coefficient == 2m);
        var rule = Assert.Single(_published);
        var definition = PromotionDefinitionJson.TryParse(Assert.Single(_versions).DefinitionJson)!;
        Assert.Equal(PromotionRule.StatusPublished, rule.Status);
        Assert.Equal(_store.Id, Assert.Single(definition.Scope.StoreIds));
        Assert.Equal(55m, definition.Params.Price);

        ev.Coefficients.Single(row => row.ScopeId == item.Id).Coefficient = 1.7m;
        var (repriced, repriceError) = await service.SetStockPriceAsync(ev.Id, batch.Id, 54m, _admin);
        Assert.Null(repriceError);
        Assert.Equal(1.7m, Assert.Single(repriced!.Coefficients, row => row.ScopeId == item.Id).Coefficient);
        Assert.Equal(PromotionRule.StatusArchived, rule.Status);

        var (rejected, overlap) = await service.SetStockPriceAsync(ev.Id, batch.Id, null, _admin,
            storePrices: [new(45m, [_store.Id]), new(46m, [_store.Id])]);
        Assert.Null(rejected);
        Assert.Contains("only once", overlap);

        var (grouped, groupError) = await service.SetStockPriceAsync(ev.Id, batch.Id, null, _admin,
            storePrices: [new(45m, [_store.Id])]);
        Assert.Null(groupError);
        var configured = Assert.Single(grouped!.Coefficients, row => row.ScopeId == item.Id);
        Assert.Null(configured.PromoPrice);
        Assert.Equal(45m, Assert.Single(configured.StorePrices!).Price);
        Assert.Equal(1.7m, configured.Coefficient);
    }
}
