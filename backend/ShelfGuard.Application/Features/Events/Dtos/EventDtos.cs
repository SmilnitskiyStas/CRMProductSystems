using ShelfGuard.Domain.Entities;

namespace ShelfGuard.Application.Features.Events.Dtos;

public sealed record EventCoefficientDto(
    Guid Id,
    string ScopeType,
    Guid? ScopeId,
    decimal Coefficient,
    string Source,
    decimal? PromoPrice = null,
    List<EventStorePrice>? StorePrices = null
);

public sealed record DemandEventDto(
    Guid Id,
    string Name,
    string EventType,
    string Scope,
    Guid? StoreId,
    List<Guid> StoreIds,
    string StartsAt,  // yyyy-MM-dd
    string EndsAt,
    bool IsRecurring,
    string? Notes,
    List<EventCoefficientDto> Coefficients
);

public sealed record UpsertEventRequest(
    string Name,
    string EventType,
    string Scope,
    Guid? StoreId,
    List<Guid>? StoreIds,
    DateOnly StartsAt,
    DateOnly EndsAt,
    bool IsRecurring,
    string? Notes,
    List<EventProductChange>? ProductChanges = null
);

public sealed record EventProductChange(
    Guid ProductId, decimal? Coefficient, decimal? PromoPrice = null, bool ClearPromoPrice = false,
    List<EventStorePrice>? StorePrices = null);

public sealed record SetStockEventPriceRequest(decimal? PromoPrice, List<EventStorePrice>? StorePrices = null);

public sealed record CreateCoefficientRequest(
    string ScopeType,
    Guid? ScopeId,
    decimal Coefficient
);

public sealed record UpdateCoefficientRequest(decimal Coefficient);

public sealed record SeedDefaultsResult(int EventsCreated, int CoefficientsCreated);
