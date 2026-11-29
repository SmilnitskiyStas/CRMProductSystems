using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using ShelfGuard.Application.Features.Production;

namespace ShelfGuard.Infrastructure.Data.Repositories;

/// <summary>Filtered, bounded recipe selectors; normal catalog RLS applies.</summary>
public sealed class ProductionItemSearch(AppDbContext db) : IProductionItemSearch
{
    public async Task<List<ProductionItemOption>> SearchAsync(bool output, string? search, Guid? selectedId, CancellationToken ct)
    {
        var query = db.Items.AsNoTracking().Where(i => i.IsActive);
        query = output ? query.Where(i => i.IsOwnProduction) : query.Where(i => i.CanUseInProduction);
        if (selectedId.HasValue) query = query.Where(i => i.Id == selectedId.Value);
        var term = search?.Trim();
        if (!string.IsNullOrEmpty(term))
        {
            var pattern = "%" + term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            var barcode = JsonSerializer.Serialize(new[] { term });
            query = query.Where(i => EF.Functions.ILike(i.Name, pattern) || EF.Functions.JsonContains(i.Barcodes, barcode));
        }
        return await query.OrderBy(i => i.Name).ThenBy(i => i.Id).Take(50)
            .Select(i => new ProductionItemOption(i.Id, i.Name, i.Unit)).ToListAsync(ct);
    }
}
