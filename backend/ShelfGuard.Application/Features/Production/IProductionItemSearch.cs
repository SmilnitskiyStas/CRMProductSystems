namespace ShelfGuard.Application.Features.Production;

public record ProductionItemOption(Guid Id, string Name, string Unit);

public interface IProductionItemSearch
{
    Task<List<ProductionItemOption>> SearchAsync(bool output, string? search, Guid? selectedId, CancellationToken ct);
}
