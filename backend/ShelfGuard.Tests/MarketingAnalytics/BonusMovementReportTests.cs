using System.Text;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NSubstitute;
using ShelfGuard.Api.Controllers;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Infrastructure.Authorization;
using ShelfGuard.Infrastructure.Data;
using ShelfGuard.Infrastructure.Data.Repositories;
using Xunit;

namespace ShelfGuard.Tests.MarketingAnalytics;

public sealed class BonusMovementReportTests
{
    [Fact]
    public async Task ScopedReportsAndExports_ExcludeOtherStoresTenantsAndUnassignedEntries()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var tenantId = Guid.NewGuid();
        var otherTenant = Guid.NewGuid();
        var store = new Location { TenantId = tenantId, Name = "Store A" };
        var otherStore = new Location { TenantId = tenantId, Name = "Store B" };
        var receipt = new PosTransaction { TenantId = tenantId, StoreId = store.Id, ReceiptNumber = "=1+1" };
        var otherReceipt = new PosTransaction { TenantId = tenantId, StoreId = otherStore.Id, ReceiptNumber = "Other" };
        var start = new DateTimeOffset(2026, 7, 1, 0, 0, 0, TimeSpan.Zero);
        var end = start.AddDays(5);
        var earned = MakeEntry(tenantId, LoyaltyEntryType.Accrual, 12m, start, receipt.Id);
        var used = MakeEntry(tenantId, LoyaltyEntryType.Redemption, -3m, start.AddDays(1), receipt.Id);
        var unassigned = MakeEntry(tenantId, LoyaltyEntryType.ManualAdjustment, -4m, start);

        db.AddRange(store, otherStore, receipt, otherReceipt, earned, used, unassigned,
            MakeEntry(tenantId, LoyaltyEntryType.Accrual, 500m, start, otherReceipt.Id),
            MakeEntry(otherTenant, LoyaltyEntryType.Accrual, 1000m, start),
            MakeEntry(tenantId, LoyaltyEntryType.Accrual, 200m, end, receipt.Id));
        await db.SaveChangesAsync();

        var report = new BonusMovementReport(db);
        var limited = new WorkAccessScope(tenantId, Guid.NewGuid(), "store_manager", false, [store.Id],
            new HashSet<string>(), new Dictionary<string, bool>());
        var filter = new BonusMovementFilter(start, end, [store.Id, otherStore.Id], LoyaltyEntryType.Redemption);
        var page = await report.ReadAsync(limited, filter, 25, default);

        Assert.Equal(1, page.Page);
        Assert.False(page.IncludesUnassigned);
        Assert.Equal(12m, page.Totals.Sum(total => total.Credited));
        Assert.Equal(3m, page.Totals.Sum(total => total.Debited));
        var row = Assert.Single(page.Rows);
        Assert.Equal(used.Id, row.Id);
        Assert.Equal("Store A", row.StoreName);
        Assert.Equal(row, Assert.Single(await report.ExportAsync(limited, filter, default)));

        var denied = await report.ReadAsync(limited, filter with { StoreIds = [otherStore.Id] }, 1, default);
        Assert.Empty(denied.Rows);
        Assert.Empty(denied.Totals);

        var full = await report.ReadAsync(limited with { TenantWide = true }, filter with { StoreIds = [], EntryType = null }, 1, default);
        Assert.True(full.IncludesUnassigned);
        Assert.Equal(1, full.Totals.Sum(total => total.UnassignedCount));
        Assert.Equal(512m, full.Totals.Sum(total => total.Credited));
        Assert.Null(Assert.Single(full.Rows, item => item.Id == unassigned.Id).StoreName);

        var work = Substitute.For<IWorkAccessContext>();
        work.GetAsync(Arg.Any<CancellationToken>()).Returns(limited);
        var controller = new BonusMovementController(new TenantAnalyticsAccess(work, Substitute.For<ITenantRepository>()), report);
        var export = Assert.IsType<FileContentResult>(await controller.Export(new DateOnly(2026, 7, 1),
            new DateOnly(2026, 7, 3), [store.Id, otherStore.Id], LoyaltyEntryType.Redemption, default));
        var csv = Encoding.UTF8.GetString(export.FileContents);
        Assert.Contains("timestamp_utc,operation,amount,receipt,store", csv);
        Assert.Contains("\"'=1+1\"", csv);
        Assert.DoesNotContain("Other", csv);
    }

    private static LoyaltyLedgerEntry MakeEntry(Guid tenantId, string type, decimal amount, DateTimeOffset timestamp,
        Guid? receiptId = null) => new()
    {
        TenantId = tenantId,
        MembershipId = Guid.NewGuid(),
        EntryType = type,
        Amount = amount,
        CreatedAt = timestamp,
        PosTransactionId = receiptId,
    };
}
