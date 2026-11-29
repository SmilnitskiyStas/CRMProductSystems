using Microsoft.EntityFrameworkCore;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Entities;

namespace ShelfGuard.Infrastructure.Data.Repositories;

public sealed record BonusMovementFilter(
    DateTimeOffset FromUtc, DateTimeOffset UntilUtc, Guid[] StoreIds, string? EntryType);

public sealed record BonusMovementTotals(string EntryType, int Count, decimal Credited, decimal Debited, int UnassignedCount);
public sealed record BonusMovementRow(Guid Id, DateTimeOffset OccurredAt, string EntryType, decimal Amount,
    string? ReceiptNumber, string? StoreName);
public sealed record BonusMovementPage(IReadOnlyList<BonusMovementTotals> Totals, IReadOnlyList<BonusMovementRow> Rows,
    int Count, int Page, int TotalPages, bool IncludesUnassigned);

public sealed class BonusMovementReport(AppDbContext db)
{
    public const int ExportLimit = 50_000;
    private const int PageSize = 50;

    public async Task<BonusMovementPage> ReadAsync(
        WorkAccessScope scope, BonusMovementFilter filter, int page, CancellationToken ct)
    {
        var entries = Entries(scope, filter);
        var totals = await entries.GroupBy(entry => entry.EntryType)
            .Select(group => new BonusMovementTotals(
                group.Key, group.Count(),
                group.Sum(entry => entry.Amount > 0 ? entry.Amount : 0),
                group.Sum(entry => entry.Amount < 0 ? -entry.Amount : 0),
                group.Count(entry => entry.PosTransactionId == null)))
            .ToListAsync(ct);
        totals.Sort((left, right) => StringComparer.Ordinal.Compare(left.EntryType, right.EntryType));

        var count = totals.Where(total => filter.EntryType == null || total.EntryType == filter.EntryType)
            .Sum(total => total.Count);
        var totalPages = count == 0 ? 1 : (count - 1) / PageSize + 1;
        var currentPage = Math.Clamp(page, 1, totalPages);
        var rows = await Rows(scope.TenantId, FilterType(entries, filter.EntryType))
            .Skip((currentPage - 1) * PageSize).Take(PageSize).ToListAsync(ct);

        return new BonusMovementPage(totals, rows, count, currentPage, totalPages, IncludesUnassigned(scope, filter));
    }

    public Task<List<BonusMovementRow>> ExportAsync(WorkAccessScope scope, BonusMovementFilter filter, CancellationToken ct) =>
        Rows(scope.TenantId, FilterType(Entries(scope, filter), filter.EntryType)).Take(ExportLimit + 1).ToListAsync(ct);

    private static bool IncludesUnassigned(WorkAccessScope scope, BonusMovementFilter filter) =>
        scope.TenantWide && filter.StoreIds.Length == 0;

    private IQueryable<LoyaltyLedgerEntry> Entries(WorkAccessScope scope, BonusMovementFilter filter)
    {
        var entries = db.LoyaltyLedgerEntries.AsNoTracking().Where(entry =>
            entry.TenantId == scope.TenantId && entry.CreatedAt >= filter.FromUtc && entry.CreatedAt < filter.UntilUtc);
        if (IncludesUnassigned(scope, filter)) return entries;

        var stores = filter.StoreIds.Length == 0
            ? scope.LocationIds
            : filter.StoreIds.Where(scope.CanLocation).Distinct().ToArray();
        var receipts = db.PosTransactions.Where(receipt => receipt.TenantId == scope.TenantId && stores.Contains(receipt.StoreId));
        return stores.Length == 0 ? entries.Where(_ => false) :
            entries.Where(entry => receipts.Any(receipt => receipt.Id == entry.PosTransactionId));
    }

    private static IQueryable<LoyaltyLedgerEntry> FilterType(IQueryable<LoyaltyLedgerEntry> entries, string? entryType) =>
        entryType is null ? entries : entries.Where(entry => entry.EntryType == entryType);

    private IQueryable<BonusMovementRow> Rows(Guid tenantId, IQueryable<LoyaltyLedgerEntry> entries) =>
        from entry in entries
        join receipt in db.PosTransactions.AsNoTracking().Where(receipt => receipt.TenantId == tenantId)
            on entry.PosTransactionId equals (Guid?)receipt.Id into receipts
        from receipt in receipts.DefaultIfEmpty()
        join store in db.Locations.AsNoTracking().Where(store => store.TenantId == tenantId)
            on (receipt == null ? null : (Guid?)receipt.StoreId) equals (Guid?)store.Id into stores
        from store in stores.DefaultIfEmpty()
        orderby entry.CreatedAt descending, entry.Id descending
        select new BonusMovementRow(entry.Id, entry.CreatedAt, entry.EntryType, entry.Amount,
            receipt == null ? null : receipt.ReceiptNumber, store == null ? null : store.Name);
}
