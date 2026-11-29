using NSubstitute;
using ShelfGuard.Application.Features.Loyalty;
using ShelfGuard.Application.Features.Pricing;
using ShelfGuard.Domain.Constants;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Configuration;
using ShelfGuard.Application.Features.Pos;
using ShelfGuard.Application.Features.Pos.Dtos;
using ShelfGuard.Application.Features.Pos.Fiscal;
using ShelfGuard.Application.Features.Promotions;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Exceptions;
using ShelfGuard.Domain.Interfaces;
using Xunit;

namespace ShelfGuard.Tests.Pos;

// ── Fakes ──────────────────────────────────────────────────────────────────

file static class PosServiceTestsIds
{
    public static readonly Guid TenantId = Guid.NewGuid();
    public static readonly Guid StoreId = Guid.NewGuid();
}

file sealed class CheckedPricingShadow : IPricingShadow
{
    public List<PricingShadowReport> Reports { get; } = [];
    public int Replays { get; private set; }
    public bool IsEnabled(Guid tenant, Guid store) => true;
    public void Observe(BasketPricingInput input, BasketPricingResult actual) => Reports.Add(PricingShadow.Compare(input, actual));
    public void ReplaySkipped() => Replays++;
    public void AssertMatched() => Assert.All(Reports, r => Assert.True(r.Outcome == "matched",
        $"Pricing shadow: {r.Outcome}: {string.Join(',', r.Differences)}"));
}

file sealed class ThrowPricingShadow(bool onEnable = false) : IPricingShadow
{
    public bool IsEnabled(Guid tenant, Guid store) => onEnable ? throw new InvalidOperationException("Synthetic observer activation failure") : true;
    public void Observe(BasketPricingInput input, BasketPricingResult actual) => throw new InvalidOperationException("Synthetic observer failure");
    public void ReplaySkipped() => throw new InvalidOperationException("Synthetic replay observer failure");
}

file sealed class FakePosRepo : IPosRepository
{
    public List<PosShift> Shifts { get; } = [];
    public List<PosTransaction> Transactions { get; } = [];
    public List<StockEvent> Events { get; } = [];
    public int SaveCount { get; private set; }
    public Action? ValidateShadow { get; set; }

    /// <summary>TASK-356: simulates a concurrent-write conflict (another sale raced this
    /// one on the same ProductStock row) on the Nth call to SaveChangesAsync.</summary>
    public int? ThrowConcurrencyOnSaveCall { get; set; }

    public Task<PosShift?> GetOpenShiftAsync(Guid tenantId, CancellationToken ct = default) =>
        Task.FromResult(Shifts.FirstOrDefault(s => s.TenantId == tenantId && s.ClosedAt is null));

    public Task<PosShift?> GetShiftByIdAsync(Guid shiftId, CancellationToken ct = default) =>
        Task.FromResult(Shifts.FirstOrDefault(s => s.Id == shiftId));

    public Task<PosShift?> GetOpenShiftForRegisterAsync(Guid registerId, CancellationToken ct = default) =>
        Task.FromResult(Shifts.FirstOrDefault(s => s.RegisterId == registerId && s.ClosedAt is null));

    public Task<int> GetNextShiftNumberAsync(Guid tenantId, Guid? registerId, CancellationToken ct = default) =>
        Task.FromResult(Shifts.Where(s => s.TenantId == tenantId && s.RegisterId == registerId)
            .Select(s => s.ShiftNumber).DefaultIfEmpty(0).Max() + 1);

    public Task<PosTransaction?> GetTransactionByClientIdAsync(Guid tenantId, Guid clientTransactionId, CancellationToken ct = default) =>
        Task.FromResult(Transactions.FirstOrDefault(t => t.TenantId == tenantId && t.ClientTransactionId == clientTransactionId));

    public int DiscardCount { get; private set; }
    public void DiscardPendingChanges() => DiscardCount++;

    public Task AddShiftAsync(PosShift shift, CancellationToken ct = default)
    {
        Shifts.Add(shift);
        return Task.CompletedTask;
    }

    public void UpdateShift(PosShift shift) { }

    public Task<PosTransaction?> GetTransactionByIdAsync(Guid id, CancellationToken ct = default) =>
        Task.FromResult(Transactions.FirstOrDefault(t => t.Id == id));

    public Task<List<PosTransaction>> GetTransactionsByShiftAsync(Guid shiftId, CancellationToken ct = default) =>
        Task.FromResult(Transactions.Where(t => t.ShiftId == shiftId).ToList());

    public Task<decimal> GetCashSalesTotalForShiftAsync(Guid shiftId, CancellationToken ct = default) =>
        Task.FromResult(Transactions
            .Where(t => t.ShiftId == shiftId && t.PaymentType == "cash")
            .Sum(t => t.TotalAmount));

    public Task AddTransactionAsync(PosTransaction tx, CancellationToken ct = default)
    {
        Transactions.Add(tx);
        return Task.CompletedTask;
    }

    public void UpdateTransaction(PosTransaction tx) { }

    public Task AddStockEventAsync(StockEvent ev, CancellationToken ct = default)
    {
        Events.Add(ev);
        return Task.CompletedTask;
    }

    public Task<List<PosTransaction>> GetPendingFiscalizationAsync(
        int maxRetries, DateTime createdBefore, CancellationToken ct = default) =>
        Task.FromResult(Transactions
            .Where(t =>
                t.Status == "pending_fiscalization" &&
                t.RetryCount < maxRetries &&
                t.CreatedAt < createdBefore)
            .ToList());

    public Task SaveChangesAsync(CancellationToken ct = default)
    {
        ValidateShadow?.Invoke();
        foreach (var tx in Transactions.Where(t => t.PricingArchiveRequired))
        {
            Assert.NotNull(tx.PricingSnapshot);
            Assert.Equal(tx.Id, tx.PricingSnapshot.TransactionId);
            Assert.Equal(PosPricingCapture.Hash(tx.PricingSnapshot.Payload), tx.PricingSnapshot.ContentHash);
            using var audit = System.Text.Json.JsonDocument.Parse(tx.PricingSnapshot.Payload);
            Assert.Equal(tx.TotalAmount, audit.RootElement.GetProperty("result").GetProperty("paid").GetDecimal());
            Assert.Equal(tx.TaxAmount, audit.RootElement.GetProperty("result").GetProperty("vat").GetDecimal());
        }
        SaveCount++;
        if (ThrowConcurrencyOnSaveCall == SaveCount)
            throw new ConcurrencyConflictException("simulated concurrent write conflict");
        return Task.CompletedTask;
    }
}

file static class AttributionAccess
{
    public static IReadOnlyList<PosTransaction> Transactions(object repo) => ((FakePosRepo)repo).Transactions;
    public static IReadOnlyList<StockEvent> Events(object repo) => ((FakePosRepo)repo).Events;
}

file sealed class FakeStockRepo : IStockRepository
{
    public List<ProductStock> Batches { get; } = [];

    public Task<List<ProductStock>> GetFefoOrderedAsync(Guid productId, Guid storeId, CancellationToken ct = default) =>
        Task.FromResult(Batches
            .Where(b => b.ProductId == productId && b.StoreId == storeId && b.Quantity > 0)
            .OrderBy(b => b.ExpiryDate)
            .ToList());

    public Task<List<ProductStock>> GetAllAsync(Guid? storeId, string? status, Guid? zoneId, Guid? productId, CancellationToken ct = default) =>
        Task.FromResult(Batches
            .Where(b => (!storeId.HasValue || b.StoreId == storeId)
                     && (!productId.HasValue || b.ProductId == productId))
            .ToList());

    public void Update(ProductStock stock) { }

    // Stubs for unused methods
    public Task<ProductStock?> GetByIdAsync(Guid id, CancellationToken ct = default) => Task.FromResult<ProductStock?>(null);
    public Task<List<ProductStock>> GetExpiringAsync(Guid? storeId, int days, CancellationToken ct = default) => Task.FromResult(new List<ProductStock>());
    public Task<List<ProductStock>> GetExpiredAsync(Guid? storeId, CancellationToken ct = default) => Task.FromResult(new List<ProductStock>());
    public Task<List<ProductStock>> GetNeedsCheckAsync(Guid? storeId, CancellationToken ct = default) => Task.FromResult(new List<ProductStock>());
    public Task<List<ProductStock>> GetActionRequiredAsync(Guid? storeId, CancellationToken ct = default) => Task.FromResult(new List<ProductStock>());
    public Task<List<ProductStock>> GetDeficitStocksAsync(Guid productId, Guid excludeStoreId, CancellationToken ct = default) => Task.FromResult(new List<ProductStock>());
    public Task<Dictionary<Guid, List<ProductStock>>> GetDeficitStocksBulkAsync(IReadOnlyCollection<Guid> productIds, CancellationToken ct = default) =>
        Task.FromResult(productIds.ToDictionary(id => id, _ => new List<ProductStock>()));
    public Task<(List<ProductStock> Items, int Total)> GetPagedAsync(Guid[]? storeIds, string? status, Guid? zoneId, Guid? productId, string? search, string? sortBy, bool? sortDescending, int page, int pageSize, Guid? categoryId = null, decimal? minQuantity = null, decimal? maxQuantity = null, CancellationToken ct = default) =>
        Task.FromResult((new List<ProductStock>(), 0));
    public Task<List<Location>> GetProductionStoresAsync(CancellationToken ct = default) => Task.FromResult(new List<Location>());
    public Task<Dictionary<string, int>> GetStatusCountsAsync(Guid[]? storeIds, CancellationToken ct = default) => Task.FromResult(new Dictionary<string, int>());
    public Task<List<(Guid? ZoneId, string ZoneName, string ZoneType, string Status)>> GetStockByZoneRawAsync(Guid[]? storeIds, CancellationToken ct = default) =>
        Task.FromResult(new List<(Guid?, string, string, string)>());
    public Task AddAsync(ProductStock stock, CancellationToken ct = default) => Task.CompletedTask;
    public Task AddMovementAsync(StockMovement movement, CancellationToken ct = default) => Task.CompletedTask;
    public Task SaveChangesAsync(CancellationToken ct = default) => Task.CompletedTask;
}

file sealed class FakeCatalogRepo : IItemRepository
{
    public List<Item> Products { get; } = [];

    public Task<Item?> GetByBarcodeAsync(string barcode, CancellationToken ct = default) =>
        Task.FromResult(Products.FirstOrDefault(p => p.Barcodes.Contains(barcode)));

    public Task<IReadOnlyList<Item>> GetByAnyBarcodeAsync(IReadOnlyList<string> barcodes, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<Item>>(Products.Where(p => p.Barcodes.Any(barcodes.Contains)).ToList());

    public Task<List<Item>> GetAllAsync(Guid? categoryId, Guid? segmentId, string? managementType, bool? uncategorized = null, CancellationToken ct = default) =>
        Task.FromResult(Products);

    public Task<(List<Item> Items, int Total)> GetPagedAsync(Guid? categoryId, Guid? segmentId, string? managementType, string? search, IReadOnlyList<Guid>? ids, string? sortBy, bool? sortDescending, int page, int pageSize, decimal? minPrice = null, decimal? maxPrice = null, bool? uncategorized = null, CancellationToken ct = default) =>
        Task.FromResult((Products, Products.Count));

    public Task<List<Item>> SearchByBarcodeFragmentAsync(Guid tenantId, string digits, int take, CancellationToken ct = default) => Task.FromResult(new List<Item>());
    public Task<(List<Item> Items, int Total)> GetCompetitorPricePageAsync(Guid tenantId, string? search, IReadOnlyList<Guid>? ids, int page, int pageSize, CancellationToken ct = default) =>
        throw new NotSupportedException();
    public Task<Item?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
        Task.FromResult(Products.FirstOrDefault(p => p.Id == id));

    public Task<Item?> GetForBarcodeMergeAsync(Guid id, CancellationToken ct = default) =>
        Task.FromResult(Products.FirstOrDefault(p => p.Id == id));

    public Task<IReadOnlyDictionary<Guid, ItemPromoInfo>> GetPromoStatesAsync(IReadOnlyList<Guid> productIds, int upcomingWithinDays, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyDictionary<Guid, ItemPromoInfo>>(new Dictionary<Guid, ItemPromoInfo>());

    public Task<IReadOnlyDictionary<Guid, ItemBufferSuggestion>> GetBufferSuggestionsAsync(IReadOnlyList<Guid> productIds, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyDictionary<Guid, ItemBufferSuggestion>>(new Dictionary<Guid, ItemBufferSuggestion>());

    public Task<ItemPromoDetail?> GetPromoDetailAsync(Guid productId, int upcomingWithinDays, CancellationToken ct = default) =>
        Task.FromResult<ItemPromoDetail?>(null);

    public Task<List<ProductSupplierSetting>> GetSupplierSettingsAsync(Guid productId, CancellationToken ct = default) => Task.FromResult(new List<ProductSupplierSetting>());
    public Task<bool> SupplierSettingExistsAsync(Guid productId, Guid supplierId, CancellationToken ct = default) => Task.FromResult(false);

    // TASK-717: zone names for the catalog "Zones" column — unused by POS tests.
    public Task<Dictionary<Guid, List<string>>> GetZoneNamesAsync(IReadOnlyList<Guid> itemIds, CancellationToken ct = default) =>
        Task.FromResult(new Dictionary<Guid, List<string>>());

    // TASK-714: product ↔ store-zone tags — unused by POS tests.
    public Task<List<ItemZoneAssignment>> GetZoneAssignmentsAsync(Guid itemId, CancellationToken ct = default) => Task.FromResult(new List<ItemZoneAssignment>());
    public Task<bool> ZoneAssignmentExistsAsync(Guid itemId, Guid zoneId, CancellationToken ct = default) => Task.FromResult(false);
    public Task<ItemZoneAssignment?> GetZoneAssignmentAsync(Guid itemId, Guid zoneId, CancellationToken ct = default) => Task.FromResult<ItemZoneAssignment?>(null);

    public Task AddAsync(Item product, CancellationToken ct = default) => Task.CompletedTask;
    public Task AddSupplierSettingAsync(ProductSupplierSetting setting, CancellationToken ct = default) => Task.CompletedTask;
    public Task AddZoneAssignmentAsync(ItemZoneAssignment assignment, CancellationToken ct = default) => Task.CompletedTask;
    public void RemoveZoneAssignment(ItemZoneAssignment assignment) { }
    public void Update(Item product) { }
    public Task SaveChangesAsync(CancellationToken ct = default) => Task.CompletedTask;
}

file sealed class FakeDiscountRepo : IDiscountRepository
{
    public List<Discount> Discounts { get; } = [];

    public Task<IReadOnlyList<Discount>> GetAllAsync(Guid tenantId, Guid? storeId = null, string? status = null, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<Discount>>(Discounts
            .Where(d => d.TenantId == tenantId
                && (!storeId.HasValue || d.StoreId == storeId)
                && (status is null || d.Status == status))
            .ToList());

    public Task<Discount?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
        Task.FromResult(Discounts.FirstOrDefault(d => d.Id == id));

    public Task AddAsync(Discount discount, CancellationToken ct = default) => Task.CompletedTask;
    public void Update(Discount discount) { }
    public Task SaveChangesAsync(CancellationToken ct = default) => Task.CompletedTask;
}

/// <summary>TASK-405 (Loyalty Фаза 0): fake ILoyaltyRepository backing PosService's new accrual/redemption path.</summary>
file sealed class FakeLoyaltyRepo : ILoyaltyRepository
{
    public Task<PosTransaction?> GetPurchaseByIdAsync(Guid tenantId, Guid membershipId, Guid purchaseId, CancellationToken ct = default) => throw new NotSupportedException();
    public Task<(List<PosTransaction> Items, int Total)> GetPurchasesPagedAsync(Guid tenantId, Guid membershipId, Guid? storeId, int page, int pageSize, CancellationToken ct = default) => throw new NotSupportedException();
    public List<LoyaltyMembership> Memberships { get; } = [];
    public List<LoyaltyLedgerEntry> LedgerEntries { get; } = [];
    public List<LoyaltyProgramSettings> Settings { get; } = [];
    public bool ProgramAvailable { get; set; } = true;
    public Task<bool> IsCheckoutProgramAvailableAsync(Guid tenantId, CancellationToken ct = default) => Task.FromResult(ProgramAvailable);
    public Task<bool> HasFirstPurchaseRewardAsync(Guid tenantId, Guid membershipId, CancellationToken ct = default) =>
        Task.FromResult(LedgerEntries.Any(e => e.TenantId == tenantId && e.MembershipId == membershipId
            && e.EntryType == LoyaltyEntryType.Reward && e.Note == "Винагорода за першу покупку"));


    public Task<LoyaltyMembership?> GetMembershipByIdAsync(Guid id, Guid tenantId, CancellationToken ct = default) =>
        Task.FromResult(Memberships.FirstOrDefault(m => m.Id == id && m.TenantId == tenantId));

    public Task<LoyaltyMembership?> GetMembershipByCardNumberAsync(long cardNumber, Guid tenantId, CancellationToken ct = default) =>
        Task.FromResult(Memberships.FirstOrDefault(m => m.CardNumber == cardNumber && m.TenantId == tenantId));

    public Task<LoyaltyMembership?> GetMembershipByTenantConsumerAsync(Guid tenantId, Guid consumerAccountId, CancellationToken ct = default) =>
        Task.FromResult(Memberships.FirstOrDefault(m => m.TenantId == tenantId && m.ConsumerAccountId == consumerAccountId));

    public Task<LoyaltyMembership?> GetMembershipByCustomerIdAsync(Guid customerId, Guid tenantId, CancellationToken ct = default) =>
        Task.FromResult(Memberships.FirstOrDefault(m => m.CustomerId == customerId && m.TenantId == tenantId));

    public Task<LoyaltyMembership?> GetMembershipByLinkedUserAsync(Guid tenantId, Guid linkedUserId, CancellationToken ct = default) =>
        Task.FromResult(Memberships.FirstOrDefault(m => m.TenantId == tenantId && m.LinkedUserId == linkedUserId));

    public Task<List<LoyaltyMembership>> GetMembershipsForConsumerAsync(Guid consumerAccountId, CancellationToken ct = default) =>
        Task.FromResult(Memberships.Where(m => m.ConsumerAccountId == consumerAccountId).ToList());

    public Task AddMembershipAsync(LoyaltyMembership membership, CancellationToken ct = default)
    {
        Memberships.Add(membership);
        return Task.CompletedTask;
    }

    public void UpdateMembership(LoyaltyMembership membership) { }

    public Task<bool> TryClaimTimestepAsync(Guid membershipId, Guid tenantId, long timestep, CancellationToken ct = default) =>
        Task.FromResult(true);

    public Task<(List<LoyaltyLedgerEntry> Items, int Total)> GetLedgerPagedAsync(
        Guid tenantId, Guid membershipId, int page, int pageSize, CancellationToken ct = default)
    {
        var items = LedgerEntries.Where(e => e.TenantId == tenantId && e.MembershipId == membershipId).ToList();
        return Task.FromResult((items, items.Count));
    }

    public Task<List<LoyaltyLedgerEntry>> GetLedgerEntriesForTransactionsAsync(
        Guid tenantId, IReadOnlyCollection<Guid> transactionIds, CancellationToken ct = default) =>
        Task.FromResult(LedgerEntries
            .Where(e => e.TenantId == tenantId && e.PosTransactionId.HasValue && transactionIds.Contains(e.PosTransactionId.Value))
            .ToList());

    public Task AddLedgerEntryAsync(LoyaltyLedgerEntry entry, CancellationToken ct = default)
    {
        LedgerEntries.Add(entry);
        return Task.CompletedTask;
    }

    public Task<LoyaltyProgramSettings?> GetSettingsAsync(Guid tenantId, CancellationToken ct = default) =>
        Task.FromResult(Settings.FirstOrDefault(s => s.TenantId == tenantId));

    public Task AddSettingsAsync(LoyaltyProgramSettings settings, CancellationToken ct = default)
    {
        Settings.Add(settings);
        return Task.CompletedTask;
    }

    public void UpdateSettings(LoyaltyProgramSettings settings) { }

    // Stubs for unused methods (TASK-615 tier ladder — not exercised by PosService tests,
    // which set LoyaltyMembership.CurrentTier directly since fakes don't run EF Include).
    public Task<List<LoyaltyTierDefinition>> GetTierLadderAsync(Guid tenantId, CancellationToken ct = default) =>
        Task.FromResult(new List<LoyaltyTierDefinition>());
    public Task AddTierAsync(LoyaltyTierDefinition tier, CancellationToken ct = default) => Task.CompletedTask;
    public void UpdateTier(LoyaltyTierDefinition tier) { }
    public void RemoveTier(LoyaltyTierDefinition tier) { }
    public Task<(List<LoyaltyTierChangeHistory> Items, int Total)> GetTierHistoryPagedAsync(
        Guid tenantId, Guid membershipId, int page, int pageSize, CancellationToken ct = default) =>
        Task.FromResult((new List<LoyaltyTierChangeHistory>(), 0));

    public Task AddTierHistoryAsync(LoyaltyTierChangeHistory history, CancellationToken ct = default) =>
        Task.CompletedTask;

    public Task SaveChangesAsync(CancellationToken ct = default) => Task.CompletedTask;
}

/// <summary>TASK-405: fake ICustomerRepository backing PosService's Customer.TotalOrders/TotalSpent update.</summary>
file sealed class FakeCustomerRepo : ICustomerRepository
{
    public Task<CustomerActivityStatsRow> GetActivityStatsAsync(Guid customerId, Guid tenantId, DateTime nowUtc, CancellationToken ct) => Task.FromResult(new CustomerActivityStatsRow(0, 0m, null, null, 0, 0m, 0, 0m, 0m));
    public Task<IReadOnlyList<CustomerStoreActivityRow>> GetStoreActivityAsync(Guid customerId, Guid tenantId, CancellationToken ct) => Task.FromResult<IReadOnlyList<CustomerStoreActivityRow>>([]);
    public Task<IReadOnlyList<CustomerMonthActivityRow>> GetMonthlyActivityAsync(Guid customerId, Guid tenantId, DateTime fromUtc, CancellationToken ct) => Task.FromResult<IReadOnlyList<CustomerMonthActivityRow>>([]);
    public Task<IReadOnlyList<CustomerTopProductRow>> GetTopProductsAsync(Guid customerId, Guid tenantId, int take, CancellationToken ct) => Task.FromResult<IReadOnlyList<CustomerTopProductRow>>([]);
    public Task<(IReadOnlyList<CustomerReceiptRow> Items, int Total)> GetReceiptsPagedAsync(Guid customerId, Guid tenantId, int page, int pageSize, CancellationToken ct) => Task.FromResult<(IReadOnlyList<CustomerReceiptRow>, int)>(([], 0));
    public List<Customer> Customers { get; } = [];

    public Task<List<Customer>> GetAllAsync(Guid tenantId, CancellationToken ct) =>
        Task.FromResult(Customers.Where(c => c.TenantId == tenantId).ToList());

    public Task<(List<Customer> Items, int Total)> GetPagedAsync(
        Guid tenantId, int page, int pageSize, string? search, CancellationToken ct)
    {
        var items = Customers.Where(c => c.TenantId == tenantId).ToList();
        return Task.FromResult((items, items.Count));
    }

    public Task<Customer?> GetByIdAsync(Guid id, Guid tenantId, CancellationToken ct) =>
        Task.FromResult(Customers.FirstOrDefault(c => c.Id == id && c.TenantId == tenantId));

    public Task<Customer?> GetByIdWithTransactionsAsync(Guid id, Guid tenantId, CancellationToken ct) =>
        Task.FromResult(Customers.FirstOrDefault(c => c.Id == id && c.TenantId == tenantId));

    public Task<bool> ExistsByPhoneAsync(string phone, Guid tenantId, Guid? excludeId, CancellationToken ct) =>
        Task.FromResult(Customers.Any(c => c.TenantId == tenantId && c.Phone == phone && c.Id != excludeId));

    public Task<Customer?> FindByPhoneAsync(string phone, Guid tenantId, CancellationToken ct) =>
        Task.FromResult(Customers.FirstOrDefault(c => c.TenantId == tenantId && c.Phone == phone));

    public Task<Customer> CreateAsync(Customer customer, CancellationToken ct)
    {
        Customers.Add(customer);
        return Task.FromResult(customer);
    }

    public Task UpdateAsync(Customer customer, CancellationToken ct) => Task.CompletedTask;

    public Task DeleteAsync(Guid id, Guid tenantId, CancellationToken ct)
    {
        Customers.RemoveAll(c => c.Id == id && c.TenantId == tenantId);
        return Task.CompletedTask;
    }
}

file sealed class FakeFiscalFactory : IFiscalServiceFactory
{
    private readonly IFiscalService _service;
    public PrroConnectionConfig? EnvFallback => null;
    public FakeFiscalFactory(IFiscalService service) => _service = service;
    public Task<IFiscalService> GetForTenantAsync(Guid tenantId, CancellationToken ct = default) => Task.FromResult(_service);
    public IFiscalService Create(Guid tenantId, PrroConnectionConfig config) => _service;
}

/// <summary>Simulates a Checkbox provider that fiscalizes instantly and successfully —
/// used to pin the TASK-356 inline (awaited) online-fiscalization behavior.</summary>
file sealed class FakeSuccessfulFiscalService : IFiscalService
{
    public Task<FiscalHealthResult> PingAsync(CancellationToken ct = default) =>
        Task.FromResult(new FiscalHealthResult(true, "fake", "FN-TEST", true, false, null));

    public Task<FiscalCashierResult> CheckCashierAsync(CancellationToken ct = default) =>
        Task.FromResult(new FiscalCashierResult(true, "Test Cashier", null));

    public Task<FiscalShiftResult> OpenShiftAsync(CancellationToken ct = default) =>
        Task.FromResult(new FiscalShiftResult("shift-1", FiscalShiftStatus.Opened, 1, DateTimeOffset.UtcNow, null));

    public Task<FiscalShiftResult> CloseShiftAsync(CancellationToken ct = default) =>
        Task.FromResult(new FiscalShiftResult("shift-1", FiscalShiftStatus.Closed, 1, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow));

    public Task<FiscalShiftResult> GetShiftStatusAsync(string providerShiftId, CancellationToken ct = default) =>
        Task.FromResult(new FiscalShiftResult(providerShiftId, FiscalShiftStatus.Opened, 1, DateTimeOffset.UtcNow, null));

    public Task<FiscalReceiptResult> CreateReceiptAsync(FiscalReceiptRequest request, CancellationToken ct = default) =>
        Task.FromResult(new FiscalReceiptResult(
            request.LocalReceiptId, FiscalReceiptStatus.Done, "FN-12345", DateTimeOffset.UtcNow, null, null));

    public Task<FiscalReceiptResult> GetReceiptStatusAsync(string providerReceiptId, CancellationToken ct = default) =>
        Task.FromResult(new FiscalReceiptResult(
            providerReceiptId, FiscalReceiptStatus.Done, "FN-12345", DateTimeOffset.UtcNow, null, null));
}

file sealed record Seeded(FakePosRepo Pos, FakeStockRepo Stock, FakeCatalogRepo Catalog, PosShift Shift, ProductStock Batch)
{
    public void Deconstruct(out FakePosRepo pos, out FakeStockRepo stock, out FakeCatalogRepo catalog, out PosShift shift, out ProductStock batch)
    {
        pos = Pos; stock = Stock; catalog = Catalog; shift = Shift; batch = Batch;
    }
}

file static class SaleSeeder
{
    public static Seeded Seed(string barcode, decimal stockQty = 10m, Guid? registerId = null)
    {
        var tenantId = PosServiceTestsIds.TenantId;
        var storeId = PosServiceTestsIds.StoreId;
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = tenantId, StoreId = storeId, RegisterId = registerId };
        pos.Shifts.Add(shift);
        var product = new Item { Id = Guid.NewGuid(), TenantId = tenantId, Barcodes = [barcode], Name = "Seed", PriceRetail = 10m };
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);
        var stock = new FakeStockRepo();
        var batch = new ProductStock
        {
            Id = Guid.NewGuid(), TenantId = tenantId, ProductId = product.Id, StoreId = storeId,
            Quantity = stockQty, QuantityInitial = stockQty,
            ExpiryDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(30)), Status = "safe",
        };
        stock.Batches.Add(batch);
        return new Seeded(pos, stock, catalog, shift, batch);
    }
}

// ── Tests ──────────────────────────────────────────────────────────────────

public sealed class PosServiceTests
{
    private static readonly Guid TenantId = PosServiceTestsIds.TenantId;
    private static readonly Guid CashierId = Guid.NewGuid();
    private static readonly Guid StoreId = PosServiceTestsIds.StoreId;

    private static PosService BuildService(
        IPosRepository? pos = null,
        IStockRepository? stock = null,
        IItemRepository? catalog = null,
        IDiscountRepository? discounts = null,
        IFiscalService? fiscal = null,
        ILoyaltyRepository? loyalty = null,
        ICustomerRepository? customers = null,
        IUserRepository? users = null,
        ICashRegisterRepository? registers = null,
        IPosPriceSnapshots? priceSnapshots = null, IPricingShadow? pricingShadow = null)
    {
        var checker = pricingShadow ?? new CheckedPricingShadow();
        if (pos is FakePosRepo fake && checker is CheckedPricingShadow checkedShadow) fake.ValidateShadow = checkedShadow.AssertMatched;
        return new PosService(
            pos ?? new FakePosRepo(),
            stock ?? new FakeStockRepo(),
            catalog ?? new FakeCatalogRepo(),
            discounts ?? new FakeDiscountRepo(),
            new FakeFiscalFactory(fiscal ?? new NoopFiscalService()),
            loyalty ?? new FakeLoyaltyRepo(),
            customers ?? new FakeCustomerRepo(),
            NullLogger<PosService>.Instance,
            users,
            registers,
            priceSnapshots: priceSnapshots, pricingShadow: checker);
    }

    [Theory][InlineData(false)][InlineData(true)]
    public async Task Pricing_shadow_failure_cannot_change_sale_stock_tax_or_committed_replay(bool activationFailure)
    {
        var t = SaleSeeder.Seed("SHADOW-FAIL");
        var svc = BuildService(t.Pos, t.Stock, t.Catalog, pricingShadow: new ThrowPricingShadow(activationFailure));
        var request = new CreateSaleRequest(t.Shift.Id, [new("SHADOW-FAIL", 1)], "Cash", 10, ClientTransactionId: Guid.NewGuid());
        var first = await svc.CreateSaleAsync(TenantId, CashierId, request);
        Assert.Null(first.Error); Assert.Equal(10, first.Sale!.Subtotal); Assert.Equal(9, t.Batch.Quantity);
        Assert.Equal(1.67m, t.Pos.Transactions[0].TaxAmount);
        var replay = await svc.CreateSaleAsync(TenantId, CashierId, request);
        Assert.Null(replay.Error); Assert.Equal(first.Sale.TransactionId, replay.Sale!.TransactionId);
        Assert.Single(t.Pos.Transactions); Assert.Equal(9, t.Batch.Quantity);
    }

    [Fact]
    public async Task Pricing_shadow_limit_is_counted_without_blocking_a_larger_legacy_receipt()
    {
        var t = SaleSeeder.Seed("SHADOW-LIMIT"); t.Batch.Quantity = 200;
        var observer = new PricingShadow(true, new HashSet<(Guid, Guid)> { (TenantId, StoreId) });
        var svc = BuildService(t.Pos, t.Stock, t.Catalog, pricingShadow: observer);
        var r = await svc.CreateSaleAsync(TenantId, CashierId, new(t.Shift.Id,
            Enumerable.Repeat(new SaleItemRequest("SHADOW-LIMIT", 1), 101).ToArray(), "Cash", 2000));
        Assert.Null(r.Error); Assert.Equal(1, observer.Counts.Limits); Assert.Equal(0, observer.Counts.Matched);
        Assert.Equal(99, t.Batch.Quantity); Assert.Single(t.Pos.Transactions);
    }

    [Fact]
    public async Task Pricing_shadow_matches_real_legacy_stock_tier_weight_redemption_and_accrual_without_extra_IO()
    {
        var t = SaleSeeder.Seed("SHADOW-MONEY"); var product = t.Catalog.Products[0]; product.PriceRetail = 10.05m; product.VatRate = 7;
        t.Batch.Status = "critical"; var discounts = new FakeDiscountRepo();
        var discount = Discount.Create(TenantId, product.Id, StoreId, 20, "expiry", priceOriginal: 10.05m,
            validFrom: DateTime.UtcNow.AddDays(2), autoApplied: true); discount.Approve(CashierId); discounts.Discounts.Add(discount);
        var tier = new LoyaltyTierDefinition { TenantId = TenantId, Name = "Synthetic tier", DiscountPercent = 10, AccrualMultiplier = 3 };
        var member = new LoyaltyMembership { TenantId = TenantId, Balance = 1000, Status = LoyaltyMembershipStatus.Active, CurrentTier = tier, CurrentTierId = tier.Id };
        var loyalty = new FakeLoyaltyRepo(); loyalty.Memberships.Add(member); loyalty.Settings.Add(new() { TenantId = TenantId, BonusUnitsPerCurrencyUnit = 100 });
        var observer = new CheckedPricingShadow(); var svc = BuildService(t.Pos, t.Stock, t.Catalog, discounts: discounts, loyalty: loyalty, pricingShadow: observer);
        var result = await svc.CreateSaleAsync(TenantId, CashierId, new(t.Shift.Id, [new("SHADOW-MONEY", .5m)], "Cash", 10,
            LoyaltyMembershipId: member.Id, RedeemAmount: 100));
        Assert.Null(result.Error); observer.AssertMatched(); Assert.Single(observer.Reports);
        Assert.Equal(2.52m, result.Sale!.Subtotal); Assert.Equal(7.56m, result.Sale.LoyaltyAccrued);
        Assert.Equal(.16m, t.Pos.Transactions.Single().TaxAmount); Assert.Equal(9.5m, t.Batch.Quantity);
    }

    [Fact]
    public async Task Offline_snapshot_preserves_price_VAT_cost_name_and_barcode_after_catalog_edits_and_replay()
    {
        var register = Guid.NewGuid(); var t = SaleSeeder.Seed("ORIGINAL", registerId: register);
        var product = t.Catalog.Products.Single();
        product.PriceRetail = 100; product.VatRate = 7; product.PricePurchase = 45; product.Name = "Original";
        product.Barcodes.Insert(0, "PRIMARY"); // sale used an alternate barcode, preserved in both responses
        var snapshots = PriceSnapshots(); var quote = Quote(snapshots, product);
        product.PriceRetail = 200; product.VatRate = 20; product.PricePurchase = 90;
        product.Name = "Changed"; product.Barcodes = ["CHANGED"];
        var service = BuildService(t.Pos, t.Stock, t.Catalog, registers: OfflineRegisters(), priceSnapshots: snapshots);
        var request = new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("ORIGINAL", 1, quote)], "Cash", 150,
            ClientTransactionId: Guid.NewGuid(), OccurredAt: DateTime.UtcNow, ExpectedTotal: 100);
        var result = await service.CreateSalesBatchAsync(TenantId, CashierId, new([request]), registerId: register);
        var sale = Assert.Single(result.Result!.Results);
        Assert.Equal("created", sale.Status); Assert.Equal(100m, sale.Sale!.Subtotal);
        Assert.Equal("ORIGINAL", Assert.Single(sale.Sale.Items).Barcode);
        var transaction = Assert.Single(t.Pos.Transactions); var line = Assert.Single(transaction.Items);
        Assert.Equal(100m, line.PriceRetail); Assert.Equal(100m, line.LineTotal);
        Assert.Equal(7m, line.VatRate); Assert.Equal(6.54m, line.VatAmount); Assert.Equal(6.54m, transaction.TaxAmount);
        Assert.Equal(45m, line.UnitCost); Assert.Equal("Original", line.ProductNameSnapshot); Assert.Equal("ORIGINAL", line.BarcodeSnapshot);
        Assert.Equal(200m, product.PriceRetail); // tracked catalog was not overwritten with old values
        var replay = await service.CreateSalesBatchAsync(TenantId, CashierId, new([request]), registerId: register);
        Assert.Equal("duplicate", Assert.Single(replay.Result!.Results).Status);
        Assert.Equal("Original", Assert.Single(replay.Result.Results[0].Sale!.Items).ProductName);
        Assert.Equal("ORIGINAL", Assert.Single(replay.Result.Results[0].Sale!.Items).Barcode);
        Assert.Single(t.Pos.Transactions); Assert.Equal(9m, t.Batch.Quantity);
        var conflict = await service.CreateSalesBatchAsync(TenantId, CashierId,
            new([request with { ExpectedTotal = 99 }]), registerId: register);
        Assert.Equal(409, Assert.Single(conflict.Result!.Results).ErrorStatusCode);
    }

    [Theory]
    [InlineData("total")]
    [InlineData("token")]
    [InlineData("missing")]
    [InlineData("time")]
    [InlineData("session")]
    public async Task Offline_unverifiable_amount_or_snapshot_is_rejected_before_stock_changes(string failure)
    {
        var register = Guid.NewGuid(); var t = SaleSeeder.Seed("VERIFY", registerId: register);
        var product = t.Catalog.Products.Single(); var snapshots = PriceSnapshots(); var quote = Quote(snapshots, product);
        var service = BuildService(t.Pos, t.Stock, t.Catalog, registers: OfflineRegisters(failure != "session"), priceSnapshots: snapshots);
        var request = new CreateSaleRequest(t.Shift.Id,
            [new SaleItemRequest("VERIFY", 1, failure == "missing" ? null : failure == "token" ? "p1.invalid" : quote)],
            "Cash", 100, ClientTransactionId: Guid.NewGuid(),
            OccurredAt: DateTime.UtcNow.AddDays(failure == "time" ? -15 : 0), ExpectedTotal: failure == "total" ? 9 : 10);
        var result = await service.CreateSalesBatchAsync(TenantId, CashierId, new([request]), registerId: register);
        Assert.Equal(failure == "session" ? 403 : 409, Assert.Single(result.Result!.Results).ErrorStatusCode);
        Assert.Empty(t.Pos.Transactions); Assert.Equal(10m, t.Batch.Quantity);
    }

    [Fact]
    public async Task Weighted_offline_line_rounds_to_the_same_cent_as_the_register()
    {
        var register = Guid.NewGuid(); var t = SaleSeeder.Seed("WEIGHT", registerId: register);
        var product = t.Catalog.Products.Single(); product.PriceRetail = 0.05m;
        var snapshots = PriceSnapshots(); var service = BuildService(t.Pos, t.Stock, t.Catalog, registers: OfflineRegisters(), priceSnapshots: snapshots);
        var request = new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("WEIGHT", 0.5m, Quote(snapshots, product))],
            "Cash", 1, ClientTransactionId: Guid.NewGuid(), OccurredAt: DateTime.UtcNow, ExpectedTotal: 0.03m);
        var result = await service.CreateSalesBatchAsync(TenantId, CashierId, new([request]), registerId: register);
        Assert.Equal("created", Assert.Single(result.Result!.Results).Status);
        Assert.Equal(0.03m, Assert.Single(t.Pos.Transactions.Single().Items).LineTotal);
    }

    private static ShelfGuard.Infrastructure.Services.PosPriceSnapshots PriceSnapshots() => new(
        new Microsoft.Extensions.Configuration.ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?> { ["Jwt:Secret"] = "synthetic-price-snapshot-secret-0123456789" }).Build());

    private static ICashRegisterRepository OfflineRegisters(bool hadSession = true)
    {
        var registers = Substitute.For<ICashRegisterRepository>();
        registers.HadSessionAtAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<DateTime>(),
            Arg.Any<TimeSpan>(), Arg.Any<CancellationToken>()).Returns(hadSession);
        return registers;
    }

    private static string Quote(IPosPriceSnapshots snapshots, Item product) => snapshots.Issue(
        new CatalogSyncRow(product.Id, product.Name, product.Barcodes, product.PriceRetail, product.VatRate,
            product.Unit, true, DateTime.UtcNow, product.CategoryId, product.TenantId, product.PricePurchase),
        DateTime.UtcNow.AddHours(-1)).Token;

    private static Item MakeProduct(string barcode = "123", decimal price = 10m) =>
        new()
        {
            Id = Guid.NewGuid(),
            TenantId = TenantId,
            Barcodes = [barcode],
            Name = "Тестовий товар",
            PriceRetail = price,
        };

    private static ProductStock MakeBatch(Guid productId, decimal qty, int daysUntilExpiry = 30) =>
        new()
        {
            Id = Guid.NewGuid(),
            TenantId = TenantId,
            ProductId = productId,
            StoreId = StoreId,
            Quantity = qty,
            QuantityInitial = qty,
            ExpiryDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(daysUntilExpiry)),
            Status = "safe",
        };

    // ── Open Shift ─────────────────────────────────────────────────────────

    [Fact]
    public async Task OpenShift_creates_shift_in_repo()
    {
        var pos = new FakePosRepo();
        var svc = BuildService(pos: pos);

        var (shift, error, _) = await svc.OpenShiftAsync(TenantId, CashierId,
            new OpenShiftRequest(StoreId, 500m));

        Assert.Null(error);
        Assert.NotNull(shift);
        Assert.Equal(StoreId, shift.StoreId);
        Assert.Single(pos.Shifts);
    }

    [Fact]
    public async Task OpenShift_returns_409_when_shift_already_open()
    {
        var pos = new FakePosRepo();
        pos.Shifts.Add(new PosShift { TenantId = TenantId, StoreId = StoreId });
        var svc = BuildService(pos: pos);

        var (shift, error, statusCode) = await svc.OpenShiftAsync(TenantId, CashierId,
            new OpenShiftRequest(StoreId));

        Assert.Null(shift);
        Assert.Equal(409, statusCode);
        Assert.NotNull(error);
    }

    [Fact]
    public async Task OpenShift_fiscal_failure_still_returns_shift()
    {
        // Noop provider returns PendingFiscalization — shift still persisted
        var pos = new FakePosRepo();
        var svc = BuildService(pos: pos, fiscal: new NoopFiscalService());

        var (shift, error, _) = await svc.OpenShiftAsync(TenantId, CashierId,
            new OpenShiftRequest(StoreId));

        Assert.Null(error);
        Assert.NotNull(shift);
        // fiscal status with noop → local_only (no provider shift id)
        Assert.Equal("local_only", shift.FiscalStatus);
    }

    // ── Close Shift ────────────────────────────────────────────────────────

    [Fact]
    public async Task CloseShift_returns_404_when_no_open_shift()
    {
        var svc = BuildService();

        var (_, error, statusCode) = await svc.CloseShiftAsync(TenantId);

        Assert.Equal(404, statusCode);
        Assert.NotNull(error);
    }

    [Fact]
    public async Task CloseShift_sets_ClosedAt()
    {
        var pos = new FakePosRepo();
        var existing = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(existing);
        var svc = BuildService(pos: pos);

        var (shift, error, _) = await svc.CloseShiftAsync(TenantId);

        Assert.Null(error);
        Assert.NotNull(shift);
        Assert.NotNull(existing.ClosedAt);
    }

    [Fact]
    public async Task CloseShift_without_cash_count_leaves_reconciliation_null()
    {
        // Backward compat: omitting the body (or ActualClosingCash) closes exactly as
        // before TASK-356 — no reconciliation performed.
        var pos = new FakePosRepo();
        var existing = new PosShift { TenantId = TenantId, StoreId = StoreId, OpeningCash = 500m };
        pos.Shifts.Add(existing);
        var svc = BuildService(pos: pos);

        var (shift, error, _) = await svc.CloseShiftAsync(TenantId, request: null);

        Assert.Null(error);
        Assert.NotNull(shift);
        Assert.Null(shift.ClosingCash);
        Assert.Null(shift.ExpectedCashAmount);
        Assert.Null(shift.CashDiscrepancy);
    }

    // ── Close Shift — cash reconciliation (TASK-356) ─────────────────────────

    [Fact]
    public async Task CloseShift_cash_count_matches_expected_zero_discrepancy()
    {
        var pos = new FakePosRepo();
        var existing = new PosShift { TenantId = TenantId, StoreId = StoreId, OpeningCash = 500m };
        pos.Shifts.Add(existing);
        // Cash sale 300 + card sale 700 — card must NOT count toward expected cash.
        pos.Transactions.Add(new PosTransaction { TenantId = TenantId, ShiftId = existing.Id, PaymentType = "cash", TotalAmount = 300m, ReceiptNumber = "R-1" });
        pos.Transactions.Add(new PosTransaction { TenantId = TenantId, ShiftId = existing.Id, PaymentType = "card", TotalAmount = 700m, ReceiptNumber = "R-2" });
        var svc = BuildService(pos: pos);

        // Expected = OpeningCash(500) + cash sales(300) = 800
        var (shift, error, _) = await svc.CloseShiftAsync(TenantId, new CloseShiftRequest(800m));

        Assert.Null(error);
        Assert.NotNull(shift);
        Assert.Equal(800m, shift.ExpectedCashAmount);
        Assert.Equal(800m, shift.ClosingCash);
        Assert.Equal(0m, shift.CashDiscrepancy);
    }

    [Fact]
    public async Task CloseShift_cash_count_shortage_returns_negative_discrepancy()
    {
        var pos = new FakePosRepo();
        var existing = new PosShift { TenantId = TenantId, StoreId = StoreId, OpeningCash = 500m };
        pos.Shifts.Add(existing);
        pos.Transactions.Add(new PosTransaction { TenantId = TenantId, ShiftId = existing.Id, PaymentType = "cash", TotalAmount = 300m, ReceiptNumber = "R-1" });
        var svc = BuildService(pos: pos);

        // Expected = 500 + 300 = 800; cashier counted only 750 — 50 missing.
        var (shift, error, _) = await svc.CloseShiftAsync(TenantId, new CloseShiftRequest(750m));

        Assert.Null(error);
        Assert.NotNull(shift);
        Assert.Equal(800m, shift.ExpectedCashAmount);
        Assert.Equal(750m, shift.ClosingCash);
        Assert.Equal(-50m, shift.CashDiscrepancy);
    }

    [Fact]
    public async Task CloseShift_cash_count_surplus_returns_positive_discrepancy()
    {
        var pos = new FakePosRepo();
        var existing = new PosShift { TenantId = TenantId, StoreId = StoreId, OpeningCash = 500m };
        pos.Shifts.Add(existing);
        pos.Transactions.Add(new PosTransaction { TenantId = TenantId, ShiftId = existing.Id, PaymentType = "cash", TotalAmount = 300m, ReceiptNumber = "R-1" });
        var svc = BuildService(pos: pos);

        // Expected = 500 + 300 = 800; cashier counted 820 — 20 extra.
        var (shift, error, _) = await svc.CloseShiftAsync(TenantId, new CloseShiftRequest(820m));

        Assert.Null(error);
        Assert.NotNull(shift);
        Assert.Equal(800m, shift.ExpectedCashAmount);
        Assert.Equal(20m, shift.CashDiscrepancy);
    }

    [Fact]
    public async Task CloseShift_negative_cash_count_returns_400()
    {
        var pos = new FakePosRepo();
        var existing = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(existing);
        var svc = BuildService(pos: pos);

        var (shift, error, statusCode) = await svc.CloseShiftAsync(TenantId, new CloseShiftRequest(-1m));

        Assert.Null(shift);
        Assert.Equal(400, statusCode);
        Assert.NotNull(error);
        // Shift must stay open — validation failed before anything was persisted.
        Assert.Null(existing.ClosedAt);
    }

    [Fact]
    public async Task CloseShift_already_closed_shift_returns_404_on_second_attempt()
    {
        var pos = new FakePosRepo();
        var existing = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(existing);
        var svc = BuildService(pos: pos);

        var (firstShift, firstError, _) = await svc.CloseShiftAsync(TenantId, new CloseShiftRequest(0m));
        Assert.Null(firstError);
        Assert.NotNull(firstShift);

        var (secondShift, secondError, statusCode) = await svc.CloseShiftAsync(TenantId, new CloseShiftRequest(0m));

        Assert.Null(secondShift);
        Assert.Equal(404, statusCode);
        Assert.NotNull(secondError);
    }

    // ── Get Current Shift ──────────────────────────────────────────────────

    [Fact]
    public async Task GetCurrentShift_returns_null_when_no_open_shift()
    {
        var svc = BuildService();
        var result = await svc.GetCurrentShiftAsync(TenantId);
        Assert.Null(result);
    }

    [Fact]
    public async Task GetCurrentShift_returns_open_shift()
    {
        var pos = new FakePosRepo();
        pos.Shifts.Add(new PosShift { TenantId = TenantId, StoreId = StoreId });
        var svc = BuildService(pos: pos);

        var result = await svc.GetCurrentShiftAsync(TenantId);

        Assert.NotNull(result);
        Assert.Equal(StoreId, result.StoreId);
    }

    // ── Create Sale ────────────────────────────────────────────────────────

    [Fact]
    public async Task CreateSale_returns_409_when_shift_not_found()
    {
        var svc = BuildService();

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(
                ShiftId: Guid.NewGuid(),
                Items: [new SaleItemRequest("123", 1)],
                PaymentType: "Cash",
                PaymentAmount: 10));

        Assert.Equal(409, statusCode);
        Assert.Null(sale);
    }

    [Fact]
    public async Task CreateSale_returns_409_when_shift_belongs_to_different_tenant()
    {
        var pos = new FakePosRepo();
        var otherTenantShift = new PosShift
        {
            TenantId = Guid.NewGuid(), // different tenant
            StoreId = StoreId,
        };
        pos.Shifts.Add(otherTenantShift);
        var svc = BuildService(pos: pos);

        var (_, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(otherTenantShift.Id, [new SaleItemRequest("123", 1)], "Cash", 10));

        Assert.Equal(409, statusCode);
    }

    [Fact]
    public async Task CreateSale_returns_400_when_barcode_not_found()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);
        var catalog = new FakeCatalogRepo(); // empty
        var svc = BuildService(pos: pos, catalog: catalog);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("UNKNOWN-BAR", 1)], "Cash", 10));

        Assert.Equal(400, statusCode);
        Assert.Contains("UNKNOWN-BAR", error);
    }

    [Fact]
    public async Task CreateSale_returns_423_when_all_batches_expired()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("EXPIRED_BAR");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        // All batches expired (daysUntilExpiry = -1)
        stock.Batches.Add(new ProductStock
        {
            Id = Guid.NewGuid(),
            TenantId = TenantId,
            ProductId = product.Id,
            StoreId = StoreId,
            Quantity = 5,
            QuantityInitial = 5,
            ExpiryDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-1)),
            Status = "expired",
        });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("EXPIRED_BAR", 1)], "Cash", 10));

        Assert.Equal(423, statusCode);
        Assert.NotNull(error);
        Assert.Contains("expired", error, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CreateSale_returns_400_when_insufficient_stock()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("LOW_STOCK");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 2)); // only 2 available

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("LOW_STOCK", 5)], "Cash", 50));

        Assert.Equal(400, statusCode);
        Assert.Contains("Insufficient stock", error);
    }

    [Fact]
    public async Task CreateSale_applies_fefo_order()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("FEFO_TEST");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        // Batch A: expires in 30 days, qty 3
        var batchA = MakeBatch(product.Id, qty: 3, daysUntilExpiry: 30);
        // Batch B: expires in 5 days (nearer!), qty 10 — FEFO should consume this first
        var batchB = MakeBatch(product.Id, qty: 10, daysUntilExpiry: 5);
        stock.Batches.Add(batchA);
        stock.Batches.Add(batchB);

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("FEFO_TEST", 2)], "Cash", 20));

        Assert.Null(error);
        Assert.NotNull(sale);

        // Batch B (nearest expiry) should be consumed first → its qty drops by 2
        Assert.Equal(8, batchB.Quantity); // consumed 2 from batchB
        Assert.Equal(3, batchA.Quantity); // batchA untouched
    }

    [Fact]
    public async Task CreateSale_fefo_spans_multiple_batches()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("MULTI_BATCH");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        var batchNear = MakeBatch(product.Id, qty: 3, daysUntilExpiry: 5);  // consumed first
        var batchFar = MakeBatch(product.Id, qty: 5, daysUntilExpiry: 30);  // remainder from here
        stock.Batches.Add(batchNear);
        stock.Batches.Add(batchFar);

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("MULTI_BATCH", 5)], "Cash", 50));

        Assert.Null(error);
        // 3 consumed from near batch (now 0), 2 from far batch (now 3)
        Assert.Equal(0, batchNear.Quantity);
        Assert.Equal(3, batchFar.Quantity);
    }

    [Fact]
    public async Task CreateSale_calculates_totals_correctly()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("TOTALS_TEST", price: 25m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("TOTALS_TEST", 3)], "Cash", 100m));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(75m, sale.Subtotal);       // 3 × 25
        Assert.Equal(25m, sale.Change);          // 100 - 75
    }

    [Fact]
    public async Task CreateSale_creates_stock_events_type_pos_sale()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("EVENT_TEST");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("EVENT_TEST", 2)], "Cash", 20));

        Assert.Contains(pos.Events, e => e.EventType == "pos_sale");
        Assert.All(pos.Events, e => Assert.Equal("pos_sale", e.EventType));
    }

    [Fact]
    public async Task CreateSale_fiscal_failure_does_not_block_sale()
    {
        // Noop = no fiscal provider → sale still committed
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("FISCAL_FAIL");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 5));

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, fiscal: new NoopFiscalService());

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("FISCAL_FAIL", 1)], "Cash", 10));

        Assert.Null(error);
        Assert.NotNull(sale);
        // Status starts as pending_fiscalization (fiscal runs async in background)
        Assert.Equal("pending_fiscalization", sale.FiscalStatus);
        Assert.Null(sale.FiscalNumber);
    }

    /// <summary>
    /// TASK-356: before this fix, online fiscalization ran on a detached, un-awaited
    /// Task.Run — the response was always built and returned before that background task
    /// could possibly complete, so a successful fiscal outcome could never be reflected in
    /// the SaleDto (untestable with a synchronous unit test, by construction). Now that the
    /// attempt is inline and awaited, a fast/successful provider response is visible
    /// directly in the returned SaleDto — this is the regression guard for that fix.
    /// </summary>
    [Fact]
    public async Task CreateSale_successful_online_fiscalization_is_reflected_in_response()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("FISCAL_OK");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 5));

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, fiscal: new FakeSuccessfulFiscalService());

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("FISCAL_OK", 1)], "Cash", 10));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal("fiscalized", sale.FiscalStatus);
        Assert.Equal("FN-12345", sale.FiscalNumber);
    }

    /// <summary>
    /// TASK-356: ProductStock now carries an xmin optimistic-concurrency token so two
    /// sales racing on the same batch can't silently oversell (see the real-Postgres
    /// PosConcurrencySalesIntegrationTests for the end-to-end proof). This test pins the
    /// service-layer half of that fix in isolation: PosService must translate a
    /// ConcurrencyConflictException raised from the final SaveChangesAsync into a clean
    /// 409 instead of letting it propagate as an unhandled exception (which would surface
    /// as a raw 500 to the cashier with no actionable message).
    /// </summary>
    [Fact]
    public async Task CreateSale_concurrency_conflict_on_commit_returns_409()
    {
        var pos = new FakePosRepo { ThrowConcurrencyOnSaveCall = 1 };
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("CONFLICT_TEST");
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 1));

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("CONFLICT_TEST", 1)], "Cash", 10));

        Assert.Null(sale);
        Assert.Equal(409, statusCode);
        Assert.NotNull(error);
        // Only the one (conflicting) SaveChangesAsync call happened — the method returned
        // immediately on the conflict instead of proceeding to attempt fiscalization.
        Assert.Equal(1, pos.SaveCount);
    }

    [Fact]
    public async Task CreateSale_returns_400_on_invalid_payment_type()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);
        var svc = BuildService(pos: pos);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("123", 1)], "Bitcoin", 10));

        Assert.Equal(400, statusCode);
        Assert.Contains("PaymentType", error);
    }

    [Fact]
    public async Task CreateSale_applies_auto_discount_for_critical_product()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("CRITICAL_PROD", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        // Batch is critical (expires in 4 days) — within CriticalDays=6 threshold
        var critBatch = new ProductStock
        {
            Id = Guid.NewGuid(),
            TenantId = TenantId,
            ProductId = product.Id,
            StoreId = StoreId,
            Quantity = 10,
            QuantityInitial = 10,
            ExpiryDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(4)),
            Status = "critical",
        };
        stock.Batches.Add(critBatch);

        // Auto-discount of 20%: discounted price = 80
        var discount = Discount.Create(
            tenantId: TenantId,
            productId: product.Id,
            storeId: StoreId,
            discountPercent: 20m,
            reason: "expiry",
            priceOriginal: 100m,
            autoApplied: true);
        discount.Approve(CashierId);

        var discounts = new FakeDiscountRepo();
        discounts.Discounts.Add(discount);

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, discounts: discounts);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("CRITICAL_PROD", 1)], "Cash", 100));

        Assert.Null(error);
        Assert.NotNull(sale);

        var item = Assert.Single(sale.Items);
        Assert.Equal(20m, item.DiscountAmount);     // 20% of 100
        Assert.Equal(80m, item.Total);              // 100 - 20
    }

    // ── Create Sale — Loyalty (TASK-405) ──────────────────────────────────

    [Fact]
    public async Task CreateSale_without_loyalty_fields_behaves_exactly_as_before()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("NO_LOYALTY", price: 20m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 5));

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("NO_LOYALTY", 1)], "Cash", 20m));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(20m, sale.Subtotal);
        Assert.Null(sale.LoyaltyAccrued);
        Assert.Null(sale.LoyaltyRedeemed);
        Assert.Null(sale.LoyaltyBalance);
    }

    [Fact]
    public async Task CreateSale_with_customerId_updates_customer_aggregates()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("CUST_AGG", price: 50m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var customer = new Customer { TenantId = TenantId, Name = "Ірина", TotalOrders = 2, TotalSpent = 100m };
        var customers = new FakeCustomerRepo();
        customers.Customers.Add(customer);

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, customers: customers);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("CUST_AGG", 1)], "Cash", 50m, CustomerId: customer.Id));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(3, customer.TotalOrders);
        Assert.Equal(150m, customer.TotalSpent);
    }

    [Fact]
    public async Task CreateSale_with_unknown_customerId_returns_400()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);
        var svc = BuildService(pos: pos);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("123", 1)], "Cash", 10, CustomerId: Guid.NewGuid()));

        Assert.Equal(400, statusCode);
        Assert.Contains("Customer", error);
    }

    [Fact]
    public async Task CreateSale_with_loyalty_membership_accrues_bonus()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("ACCRUAL", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var membership = new LoyaltyMembership { TenantId = TenantId, Balance = 0m, Status = LoyaltyMembershipStatus.Active };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = TenantId, IsEnabled = true, AccrualRatePercent = 10m });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("ACCRUAL", 1)], "Cash", 100m, LoyaltyMembershipId: membership.Id));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(10m, sale.LoyaltyAccrued);
        Assert.Equal(10m, membership.Balance);
        Assert.Equal(10m, sale.LoyaltyBalance);
        Assert.Single(loyalty.LedgerEntries);
        Assert.Equal(LoyaltyEntryType.Accrual, loyalty.LedgerEntries[0].EntryType);
    }

    [Fact]
    public async Task CreateSale_with_redemption_reduces_total_and_records_ledger()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("REDEEM", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var membership = new LoyaltyMembership { TenantId = TenantId, Balance = 50m, Status = LoyaltyMembershipStatus.Active };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings
        {
            TenantId = TenantId, IsEnabled = true, AccrualRatePercent = 0m, RedemptionCapPercent = 50m,
        });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("REDEEM", 1)], "Cash", 80m,
                LoyaltyMembershipId: membership.Id, RedeemAmount: 20m));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(80m, sale.Subtotal);       // 100 - 20 redeemed
        Assert.Equal(20m, sale.LoyaltyRedeemed);
        Assert.Equal(30m, membership.Balance);  // 50 - 20
        Assert.Single(loyalty.LedgerEntries);
        Assert.Equal(LoyaltyEntryType.Redemption, loyalty.LedgerEntries[0].EntryType);
        Assert.Equal(-20m, loyalty.LedgerEntries[0].Amount);
    }

    [Fact]
    public async Task CreateSale_applies_bonus_units_conversion_to_accrual_and_redemption()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);
        var product = MakeProduct("CONVERT_POINTS", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);
        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));
        var membership = new LoyaltyMembership { TenantId = TenantId, Balance = 1_000m, Status = LoyaltyMembershipStatus.Active };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings
        {
            TenantId = TenantId,
            IsEnabled = true,
            AccrualRatePercent = 10m,
            RedemptionCapPercent = 100m,
            BonusUnitsPerCurrencyUnit = 100,
        });
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("CONVERT_POINTS", 1)], "Cash", 99m,
                LoyaltyMembershipId: membership.Id, RedeemAmount: 100m));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(99m, sale.Subtotal);              // 100 bonusів = 1 грн знижки
        Assert.Equal(100m, sale.LoyaltyRedeemed);     // API та баланс залишаються в бонусних одиницях
        Assert.Equal(990m, sale.LoyaltyAccrued);      // 10% від 99 грн × 100 бонусів/грн
        Assert.Equal(1_890m, membership.Balance);
    }

    [Fact]
    public async Task CreateSale_redemption_over_cap_returns_400()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("OVERCAP", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var membership = new LoyaltyMembership { TenantId = TenantId, Balance = 100m, Status = LoyaltyMembershipStatus.Active };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = TenantId, IsEnabled = true, RedemptionCapPercent = 50m });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        // Cap is 50% of 100 = 50; trying to redeem 60 must fail.
        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("OVERCAP", 1)], "Cash", 40m,
                LoyaltyMembershipId: membership.Id, RedeemAmount: 60m));

        Assert.Equal(400, statusCode);
        Assert.Contains("cap", error, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(100m, membership.Balance); // unchanged
        Assert.Empty(loyalty.LedgerEntries);
    }

    [Fact]
    public async Task CreateSale_redemption_over_balance_returns_400()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("OVERBALANCE", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var membership = new LoyaltyMembership { TenantId = TenantId, Balance = 5m, Status = LoyaltyMembershipStatus.Active };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = TenantId, IsEnabled = true, RedemptionCapPercent = 100m });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("OVERBALANCE", 1)], "Cash", 90m,
                LoyaltyMembershipId: membership.Id, RedeemAmount: 10m));

        Assert.Equal(400, statusCode);
        Assert.Contains("Insufficient loyalty balance", error);
    }

    [Fact]
    public async Task CreateSale_blocked_membership_returns_400()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var membership = new LoyaltyMembership { TenantId = TenantId, Status = LoyaltyMembershipStatus.Blocked };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);

        var svc = BuildService(pos: pos, loyalty: loyalty);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("123", 1)], "Cash", 10, LoyaltyMembershipId: membership.Id));

        Assert.Equal(400, statusCode);
        Assert.Contains("blocked", error, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CreateSale_redeemAmount_without_membershipId_returns_400()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);
        var svc = BuildService(pos: pos);

        var (sale, error, statusCode) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("123", 1)], "Cash", 10, RedeemAmount: 5m));

        Assert.Equal(400, statusCode);
        Assert.Contains("LoyaltyMembershipId", error);
    }

    [Fact]
    public async Task CreateSale_loyalty_disabled_by_settings_skips_accrual_but_still_sells()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("DISABLED_PROGRAM", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var membership = new LoyaltyMembership { TenantId = TenantId, Balance = 0m, Status = LoyaltyMembershipStatus.Active };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = TenantId, IsEnabled = false, AccrualRatePercent = 10m });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("DISABLED_PROGRAM", 1)], "Cash", 100m,
                LoyaltyMembershipId: membership.Id));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Null(sale.LoyaltyAccrued);
        Assert.Equal(0m, membership.Balance);
        Assert.Empty(loyalty.LedgerEntries);
    }

    // ── Create Sale — Loyalty tier ladder (TASK-615) ──────────────────────

    /// <summary>Regression pin: a membership with no CurrentTier assigned yet (nightly
    /// recompute hasn't run) must behave exactly as before tier support existed — accrual
    /// multiplier 1.0, discount 0%.</summary>
    [Fact]
    public async Task CreateSale_membership_without_tier_behaves_exactly_as_before()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("NO_TIER", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        // CurrentTierId/CurrentTier both left unset — same as every membership before TASK-613.
        var membership = new LoyaltyMembership { TenantId = TenantId, Balance = 0m, Status = LoyaltyMembershipStatus.Active };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = TenantId, IsEnabled = true, AccrualRatePercent = 10m });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("NO_TIER", 1)], "Cash", 100m, LoyaltyMembershipId: membership.Id));

        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(100m, sale.Subtotal);   // no tier discount
        Assert.Equal(10m, sale.LoyaltyAccrued); // 10% of 100, multiplier 1.0
        Assert.Equal(10m, membership.Balance);
        var item = Assert.Single(sale.Items);
        Assert.Equal(0m, item.DiscountAmount);
    }

    [Fact]
    public async Task CreateSale_uses_current_tier_cashback_percent()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("TIER_MULTIPLIER", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var tier = new LoyaltyTierDefinition
        {
            TenantId = TenantId, Name = "Gold", SortOrder = 1, AccrualMultiplier = 15m, DiscountPercent = 0m,
        };
        var membership = new LoyaltyMembership
        {
            TenantId = TenantId, Balance = 0m, Status = LoyaltyMembershipStatus.Active,
            CurrentTierId = tier.Id, CurrentTier = tier,
        };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = TenantId, IsEnabled = true, AccrualRatePercent = 10m });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("TIER_MULTIPLIER", 1)], "Cash", 100m, LoyaltyMembershipId: membership.Id));

        Assert.Null(error);
        Assert.NotNull(sale);
        // The tier owns its cashback directly: 15% of 100 = 15.
        Assert.Equal(15m, sale.LoyaltyAccrued);
        Assert.Equal(15m, membership.Balance);
    }

    [Fact]
    public async Task CreateSale_tier_discount_reduces_item_total_and_accrual_base()
    {
        var pos = new FakePosRepo();
        var shift = new PosShift { TenantId = TenantId, StoreId = StoreId };
        pos.Shifts.Add(shift);

        var product = MakeProduct("TIER_DISCOUNT", price: 100m);
        var catalog = new FakeCatalogRepo();
        catalog.Products.Add(product);

        var stock = new FakeStockRepo();
        stock.Batches.Add(MakeBatch(product.Id, qty: 10));

        var tier = new LoyaltyTierDefinition
        {
            TenantId = TenantId, Name = "Platinum", SortOrder = 1, AccrualMultiplier = 10m, DiscountPercent = 10m,
        };
        var membership = new LoyaltyMembership
        {
            TenantId = TenantId, Balance = 0m, Status = LoyaltyMembershipStatus.Active,
            CurrentTierId = tier.Id, CurrentTier = tier,
        };
        var loyalty = new FakeLoyaltyRepo();
        loyalty.Memberships.Add(membership);
        loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = TenantId, IsEnabled = true, AccrualRatePercent = 10m });

        var svc = BuildService(pos: pos, stock: stock, catalog: catalog, loyalty: loyalty);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("TIER_DISCOUNT", 1)], "Cash", 90m, LoyaltyMembershipId: membership.Id));

        Assert.Null(error);
        Assert.NotNull(sale);

        var item = Assert.Single(sale.Items);
        Assert.Equal(10m, item.DiscountAmount);  // 10% of 100
        Assert.Equal(90m, item.Total);
        Assert.Equal(90m, sale.Subtotal);        // tx.TotalAmount already net of the tier discount

        // Accrual base is the discounted total: 10% of 90 = 9.
        Assert.Equal(9m, sale.LoyaltyAccrued);
        Assert.Equal(9m, membership.Balance);
    }

    // ── List Sales ─────────────────────────────────────────────────────────

    [Fact]
    public async Task GetSalesForShift_returns_empty_list_when_no_transactions()
    {
        var svc = BuildService();
        var result = await svc.GetSalesForShiftAsync(TenantId, Guid.NewGuid());
        Assert.Empty(result.Items);
        Assert.Equal(0, result.TotalAmount);
    }

    // ── List Sales — Customer + Loyalty mapping (TASK-410) ─────────────────

    [Fact]
    public async Task GetSalesForShift_maps_customer_and_leaves_loyalty_null_with_no_ledger_activity()
    {
        var pos = new FakePosRepo();
        var shiftId = Guid.NewGuid();
        var customer = new Customer { TenantId = TenantId, Name = "Ірина" };
        var tx = new PosTransaction
        {
            TenantId = TenantId,
            ShiftId = shiftId,
            PaymentType = "cash",
            TotalAmount = 100m,
            ReceiptNumber = "R-1",
            CustomerId = customer.Id,
            Customer = customer, // FakePosRepo doesn't run EF Include — set directly.
        };
        pos.Transactions.Add(tx);

        var svc = BuildService(pos: pos);
        var result = await svc.GetSalesForShiftAsync(TenantId, shiftId);

        var sale = Assert.Single(result.Items);
        Assert.Equal(customer.Id, sale.CustomerId);
        Assert.Equal("Ірина", sale.CustomerName);
        Assert.Null(sale.LoyaltyAccrued);
        Assert.Null(sale.LoyaltyRedeemed);
        Assert.Null(sale.LoyaltyBalance);
    }

    [Fact]
    public async Task GetSalesForShift_maps_accrual_only_ledger_entry()
    {
        var pos = new FakePosRepo();
        var shiftId = Guid.NewGuid();
        var tx = new PosTransaction
        {
            TenantId = TenantId, ShiftId = shiftId, PaymentType = "cash",
            TotalAmount = 100m, ReceiptNumber = "R-1",
        };
        pos.Transactions.Add(tx);

        var loyalty = new FakeLoyaltyRepo();
        loyalty.LedgerEntries.Add(new LoyaltyLedgerEntry
        {
            TenantId = TenantId,
            MembershipId = Guid.NewGuid(),
            EntryType = LoyaltyEntryType.Accrual,
            Amount = 10m,
            BalanceAfter = 40m,
            PosTransactionId = tx.Id,
        });

        var svc = BuildService(pos: pos, loyalty: loyalty);
        var result = await svc.GetSalesForShiftAsync(TenantId, shiftId);

        var sale = Assert.Single(result.Items);
        Assert.Equal(10m, sale.LoyaltyAccrued);
        Assert.Null(sale.LoyaltyRedeemed);
        Assert.Equal(40m, sale.LoyaltyBalance);
    }

    [Fact]
    public async Task GetSalesForShift_balance_reflects_last_ledger_entry_when_both_redemption_and_accrual_exist()
    {
        var pos = new FakePosRepo();
        var shiftId = Guid.NewGuid();
        var tx = new PosTransaction
        {
            TenantId = TenantId, ShiftId = shiftId, PaymentType = "cash",
            TotalAmount = 80m, ReceiptNumber = "R-1",
        };
        pos.Transactions.Add(tx);

        // Mirrors CreateSaleAsync's write order: redemption entry persisted first, accrual
        // second — explicit CreatedAt values (rather than relying on two back-to-back
        // DateTimeOffset.UtcNow calls) so the "last entry wins" ordering is deterministic.
        var membershipId = Guid.NewGuid();
        var loyalty = new FakeLoyaltyRepo();
        var now = DateTimeOffset.UtcNow;
        loyalty.LedgerEntries.Add(new LoyaltyLedgerEntry
        {
            TenantId = TenantId,
            MembershipId = membershipId,
            EntryType = LoyaltyEntryType.Redemption,
            Amount = -20m,
            BalanceAfter = 30m,
            PosTransactionId = tx.Id,
            CreatedAt = now,
        });
        loyalty.LedgerEntries.Add(new LoyaltyLedgerEntry
        {
            TenantId = TenantId,
            MembershipId = membershipId,
            EntryType = LoyaltyEntryType.Accrual,
            Amount = 8m,
            BalanceAfter = 38m,
            PosTransactionId = tx.Id,
            CreatedAt = now.AddMilliseconds(1),
        });

        var svc = BuildService(pos: pos, loyalty: loyalty);
        var result = await svc.GetSalesForShiftAsync(TenantId, shiftId);

        var sale = Assert.Single(result.Items);
        Assert.Equal(8m, sale.LoyaltyAccrued);
        Assert.Equal(20m, sale.LoyaltyRedeemed); // positive, sign flipped from the stored -20m
        Assert.Equal(38m, sale.LoyaltyBalance);  // last entry (accrual) wins, not redemption's 30m
    }
    // ── Cashier app: register binding, idempotency, batch sync ─────────────

    [Fact]
    public async Task CreateSale_same_ClientTransactionId_twice_creates_one_transaction()
    {
        var (pos, stock, catalog, shift, batch) = SaleSeeder.Seed("IDEMP-1");
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);
        var clientId = Guid.NewGuid();
        var request = new CreateSaleRequest(
            shift.Id, [new SaleItemRequest("IDEMP-1", 2)], "Cash", 20, ClientTransactionId: clientId);

        var (first, err1, _) = await svc.CreateSaleAsync(TenantId, CashierId, request);
        var (second, err2, _) = await svc.CreateSaleAsync(TenantId, CashierId, request);

        Assert.Null(err1);
        Assert.Null(err2);
        Assert.Single(pos.Transactions);
        Assert.Equal(first!.TransactionId, second!.TransactionId);
        Assert.Equal(first.ReceiptNumber, second.ReceiptNumber);
        Assert.Equal(8m, batch.Quantity); // FEFO write-down happened exactly once
        Assert.Equal(clientId, pos.Transactions[0].ClientTransactionId);
    }

    [Fact]
    public async Task CreateSale_replay_returns_same_tendered_amount_and_change()
    {
        var (pos, stock, catalog, shift, _) = SaleSeeder.Seed("IDEMP-CHG");
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);
        var request = new CreateSaleRequest(
            shift.Id, [new SaleItemRequest("IDEMP-CHG", 1)], "Cash", 100, ClientTransactionId: Guid.NewGuid());

        var (first, _, _) = await svc.CreateSaleAsync(TenantId, CashierId, request);
        var (second, _, _) = await svc.CreateSaleAsync(TenantId, CashierId, request);

        Assert.True(first!.Change > 0);
        Assert.Equal(100m, second!.PaymentAmount);
        Assert.Equal(first.Change, second.Change);
    }

    [Fact]
    public async Task OpenShift_assigns_local_sequential_number_per_register()
    {
        var pos = new FakePosRepo();
        var svc = BuildService(pos: pos);
        var regA = Guid.NewGuid();

        var (a, _, _) = await svc.OpenShiftAsync(TenantId, CashierId, new OpenShiftRequest(StoreId), registerId: regA);
        await svc.CloseShiftAsync(TenantId, registerId: regA);
        var (a2, _, _) = await svc.OpenShiftAsync(TenantId, CashierId, new OpenShiftRequest(StoreId), registerId: regA);

        Assert.Equal(1, a!.ShiftNumber);
        Assert.Equal(2, a2!.ShiftNumber);
    }

    [Fact]
    public async Task CreateSale_without_ClientTransactionId_is_not_deduplicated()
    {
        var (pos, stock, catalog, shift, _) = SaleSeeder.Seed("IDEMP-2");
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);
        var request = new CreateSaleRequest(shift.Id, [new SaleItemRequest("IDEMP-2", 1)], "Cash", 10);

        await svc.CreateSaleAsync(TenantId, CashierId, request);
        await svc.CreateSaleAsync(TenantId, CashierId, request);

        Assert.Equal(2, pos.Transactions.Count);
    }

    [Fact]
    public async Task CreateSale_stamps_register_and_rejects_shift_of_another_register()
    {
        var registerId = Guid.NewGuid();
        var (pos, stock, catalog, shift, _) = SaleSeeder.Seed("REG-1", registerId: registerId);
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);
        var request = new CreateSaleRequest(shift.Id, [new SaleItemRequest("REG-1", 1)], "Cash", 10);

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId, request, registerId: registerId);
        Assert.Null(error);
        Assert.NotNull(sale);
        Assert.Equal(registerId, pos.Transactions.Single().CashRegisterId);

        var (rejected, err2, status) = await svc.CreateSaleAsync(
            TenantId, CashierId, request, registerId: Guid.NewGuid());
        Assert.Null(rejected);
        Assert.Equal(409, status);
        Assert.NotNull(err2);
    }

    [Fact]
    public async Task OpenShift_is_scoped_per_register()
    {
        var pos = new FakePosRepo();
        var svc = BuildService(pos: pos);
        var regA = Guid.NewGuid();
        var regB = Guid.NewGuid();

        var (a, errA, _) = await svc.OpenShiftAsync(TenantId, CashierId, new OpenShiftRequest(StoreId), registerId: regA);
        var (b, errB, _) = await svc.OpenShiftAsync(TenantId, CashierId, new OpenShiftRequest(StoreId), registerId: regB);
        var (dup, _, dupStatus) = await svc.OpenShiftAsync(TenantId, CashierId, new OpenShiftRequest(StoreId), registerId: regA);

        Assert.Null(errA);
        Assert.Null(errB);
        Assert.NotNull(a);
        Assert.NotNull(b);
        Assert.Null(dup);
        Assert.Equal(409, dupStatus);
        Assert.Equal(regA, pos.Shifts[0].RegisterId);
        Assert.Equal(2, pos.Shifts.Count);
    }

    [Fact]
    public async Task BatchSales_reports_partial_failure_and_duplicates_per_item()
    {
        var (pos, stock, catalog, shift, batch) = SaleSeeder.Seed("BATCH-1");
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);

        var okId = Guid.NewGuid();
        var badId = Guid.NewGuid();
        var batchRequest = new BatchSalesRequest(
        [
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("BATCH-1", 1)], "Cash", 10, ClientTransactionId: okId),
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("NO-SUCH-BARCODE", 1)], "Cash", 10, ClientTransactionId: badId),
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("BATCH-1", 1)], "Cash", 10, ClientTransactionId: okId), // replay
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("BATCH-1", 1)], "Cash", 10), // no client id
        ]);

        var (result, error, _) = await svc.CreateSalesBatchAsync(TenantId, CashierId, batchRequest);

        Assert.Null(error);
        var r = result!.Results;
        Assert.Equal(4, r.Count);
        Assert.Equal("created", r[0].Status);
        Assert.Equal("failed", r[1].Status);
        Assert.Equal(400, r[1].ErrorStatusCode);
        Assert.Equal("duplicate", r[2].Status);
        Assert.Equal(r[0].Sale!.TransactionId, r[2].Sale!.TransactionId);
        Assert.Equal("failed", r[3].Status);
        Assert.Equal(400, r[3].ErrorStatusCode);

        Assert.Single(pos.Transactions);   // only the first item persisted a sale
        Assert.Equal(9m, batch.Quantity);  // sold once
        Assert.True(pos.DiscardCount >= 1); // the failed item's pending changes were dropped
    }

    [Fact]
    public async Task BatchSales_rejects_empty_and_oversized_batches()
    {
        var svc = BuildService();

        var (_, emptyErr, emptyStatus) = await svc.CreateSalesBatchAsync(TenantId, CashierId, new BatchSalesRequest([]));
        Assert.Equal(400, emptyStatus);
        Assert.NotNull(emptyErr);

        var tooMany = Enumerable.Range(0, PosService.MaxBatchSales + 1)
            .Select(_ => new CreateSaleRequest(Guid.NewGuid(), [new SaleItemRequest("X", 1)], "Cash", 1, ClientTransactionId: Guid.NewGuid()))
            .ToList();
        var (_, bigErr, bigStatus) = await svc.CreateSalesBatchAsync(TenantId, CashierId, new BatchSalesRequest(tooMany));
        Assert.Equal(400, bigStatus);
        Assert.NotNull(bigErr);
    }
    // ── Idempotency hardening: a reused key must not "succeed" with a different sale ─────

    [Fact]
    public async Task Replay_with_different_items_is_409_not_the_stored_sale()
    {
        var (pos, stock, catalog, shift, _) = SaleSeeder.Seed("KEY-1");
        var other = new Item { Id = Guid.NewGuid(), TenantId = TenantId, Barcodes = ["KEY-2"], Name = "Other", PriceRetail = 5m };
        catalog.Products.Add(other);
        stock.Batches.Add(new ProductStock
        {
            Id = Guid.NewGuid(), TenantId = TenantId, ProductId = other.Id, StoreId = StoreId,
            Quantity = 10, QuantityInitial = 10,
            ExpiryDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(30)), Status = "safe",
        });
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);
        var key = Guid.NewGuid();

        var (first, e1, _) = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("KEY-1", 1)], "Cash", 10, ClientTransactionId: key));
        Assert.Null(e1);

        var differentItem = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("KEY-2", 1)], "Cash", 10, ClientTransactionId: key));
        var differentQty = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("KEY-1", 3)], "Cash", 30, ClientTransactionId: key));
        var differentPayment = await svc.CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(shift.Id, [new SaleItemRequest("KEY-1", 1)], "Card", 10, ClientTransactionId: key));

        foreach (var r in new[] { differentItem, differentQty, differentPayment })
        {
            Assert.Null(r.Sale);
            Assert.Equal(409, r.StatusCode);
        }

        Assert.Single(pos.Transactions);
        Assert.Equal(first!.TransactionId, pos.Transactions[0].Id);
    }

    [Fact]
    public async Task Replay_from_another_register_is_409_and_batch_reports_it_as_failed()
    {
        var registerA = Guid.NewGuid();
        var (pos, stock, catalog, shift, _) = SaleSeeder.Seed("KEY-REG", registerId: registerA);
        var svc = BuildService(pos: pos, stock: stock, catalog: catalog);
        var key = Guid.NewGuid();
        var request = new CreateSaleRequest(shift.Id, [new SaleItemRequest("KEY-REG", 1)], "Cash", 10, ClientTransactionId: key);

        var (sale, err, _) = await svc.CreateSaleAsync(TenantId, CashierId, request, registerId: registerA);
        Assert.Null(err);

        var sameRegister = await svc.CreateSaleAsync(TenantId, CashierId, request, registerId: registerA);
        Assert.Equal(sale!.TransactionId, sameRegister.Sale!.TransactionId);

        var otherRegister = await svc.CreateSaleAsync(TenantId, CashierId, request, registerId: Guid.NewGuid());
        Assert.Equal(409, otherRegister.StatusCode);

        var (batch, _, _) = await svc.CreateSalesBatchAsync(
            TenantId, CashierId, new BatchSalesRequest([request]), registerId: Guid.NewGuid());
        var item = Assert.Single(batch!.Results);
        Assert.Equal("failed", item.Status);
        Assert.Equal(409, item.ErrorStatusCode);
        Assert.Single(pos.Transactions);
    }
    // ── Offline sync attribution (TASK-730) ────────────────────────────────

    private sealed class Attribution
    {
        public Guid RegisterId { get; } = Guid.NewGuid();
        public List<RegisterSession> Sessions { get; } = [];
        public Dictionary<Guid, User> Users { get; } = [];
        public PosService Svc { get; }
        public FakePosRepoHandle Pos { get; }
        public PosShift Shift { get; }
        public ProductStock Batch { get; }
        public readonly Guid TokenCashier = Guid.NewGuid();

        public Attribution(string barcode)
        {
            var (pos, stock, catalog, shift, batch) = SaleSeeder.Seed(barcode, stockQty: 50m, registerId: RegisterId);
            Shift = shift;
            Batch = batch;
            Pos = new FakePosRepoHandle(pos);

            var registers = Substitute.For<ICashRegisterRepository>();
            registers.GetByIdAsync(RegisterId, Arg.Any<CancellationToken>())
                .Returns(new CashRegister { Id = RegisterId, TenantId = TenantId, StoreId = StoreId, Number = 1, Name = "r" });
            registers.HadSessionAtAsync(default, default, default, default, default).ReturnsForAnyArgs(ci =>
            {
                var (reg, cashier, at, tol) = (ci.ArgAt<Guid>(0), ci.ArgAt<Guid>(1), ci.ArgAt<DateTime>(2), ci.ArgAt<TimeSpan>(3));
                return Sessions.Any(x => x.RegisterId == reg && x.CashierId == cashier && x.StartedAt <= at
                                         && (x.EndedAt == null || x.EndedAt >= at - tol));
            });

            var users = Substitute.For<IUserRepository>();
            users.GetByIdAsync(default, default).ReturnsForAnyArgs(ci => Users.GetValueOrDefault(ci.ArgAt<Guid>(0)));

            Svc = BuildService(pos: pos, stock: stock, catalog: catalog, users: users, registers: registers);
        }

        public User AddUser(string role = AppRoles.Cashier, Guid? storeId = null, bool active = true)
        {
            var u = User.Create(TenantId, $"{Guid.NewGuid():N}@x.test", "Colleague", "pw", role, storeId ?? StoreId);
            if (!active) u.Deactivate();
            Users[u.Id] = u;
            return u;
        }

        public void AddSession(Guid cashier, DateTime start, DateTime? end = null) =>
            Sessions.Add(new RegisterSession { TenantId = TenantId, RegisterId = RegisterId, CashierId = cashier, StartedAt = start, EndedAt = end });

        public CreateSaleRequest Sale(string barcode, Guid? cashier = null, DateTime? at = null, Guid? key = null) =>
            new(Shift.Id, [new SaleItemRequest(barcode, 1)], "Cash", 10,
                ClientTransactionId: key ?? Guid.NewGuid(), CashierId: cashier, OccurredAt: at);

        public async Task<BatchSaleItemResultDto> Flush(CreateSaleRequest sale)
        {
            var (result, error, _) = await Svc.CreateSalesBatchAsync(
                TenantId, TokenCashier, new BatchSalesRequest([sale]), registerId: RegisterId);
            Assert.Null(error);
            return Assert.Single(result!.Results);
        }
    }

    // The repo is a file-local fake; expose just what the attribution tests read.
    private sealed class FakePosRepoHandle(object inner)
    {
        public IReadOnlyList<PosTransaction> Transactions => AttributionAccess.Transactions(inner);
        public IReadOnlyList<StockEvent> Events => AttributionAccess.Events(inner);
    }

    [Fact]
    public async Task Batch_sale_of_cashier_A_flushed_by_B_is_recorded_under_A()
    {
        var t = new Attribution("ATTR-1");
        var a = t.AddUser();
        var now = DateTime.UtcNow;
        t.AddSession(a.Id, now.AddHours(-3), now.AddHours(-1));          // A worked, then B signed in
        t.AddSession(t.TokenCashier, now.AddHours(-1));

        var item = await t.Flush(t.Sale("ATTR-1", cashier: a.Id, at: now.AddHours(-2)));

        Assert.Equal("created", item.Status);
        var tx = Assert.Single(t.Pos.Transactions);
        Assert.Equal(a.Id, tx.CashierId);
        Assert.All(t.Pos.Events, e => Assert.Equal(a.Id, e.PerformedBy));
    }

    [Fact]
    public async Task Batch_sale_without_or_with_own_CashierId_is_recorded_under_the_token_cashier()
    {
        var t = new Attribution("ATTR-2");

        await t.Flush(t.Sale("ATTR-2"));
        await t.Flush(t.Sale("ATTR-2", cashier: t.TokenCashier));

        Assert.All(t.Pos.Transactions, tx => Assert.Equal(t.TokenCashier, tx.CashierId));
        Assert.Equal(2, t.Pos.Transactions.Count);
    }

    [Fact]
    public async Task Batch_sale_for_a_cashier_with_no_session_on_this_register_fails()
    {
        var t = new Attribution("ATTR-3");
        var stranger = t.AddUser();

        var item = await t.Flush(t.Sale("ATTR-3", cashier: stranger.Id, at: DateTime.UtcNow.AddMinutes(-10)));

        Assert.Equal("failed", item.Status);
        Assert.Equal(403, item.ErrorStatusCode);
        Assert.Empty(t.Pos.Transactions);
    }

    [Fact]
    public async Task Batch_attribution_respects_the_session_window_with_5_minute_end_tolerance()
    {
        var t = new Attribution("ATTR-4");
        var a = t.AddUser();
        var now = DateTime.UtcNow;
        t.AddSession(a.Id, now.AddHours(-3), now.AddHours(-2));

        var before = await t.Flush(t.Sale("ATTR-4", a.Id, now.AddHours(-4)));                         // before session start
        var withinTolerance = await t.Flush(t.Sale("ATTR-4", a.Id, now.AddHours(-2).AddMinutes(3)));  // 3 min after end
        var afterTolerance = await t.Flush(t.Sale("ATTR-4", a.Id, now.AddHours(-2).AddMinutes(10)));  // 10 min after end

        Assert.Equal("failed", before.Status);
        Assert.Equal("created", withinTolerance.Status);
        Assert.Equal("failed", afterTolerance.Status);
    }

    [Fact]
    public async Task Batch_attribution_without_OccurredAt_uses_now_and_needs_an_open_or_just_ended_session()
    {
        var t = new Attribution("ATTR-5");
        var open = t.AddUser();
        var longGone = t.AddUser();
        t.AddSession(open.Id, DateTime.UtcNow.AddHours(-1));
        t.AddSession(longGone.Id, DateTime.UtcNow.AddHours(-5), DateTime.UtcNow.AddHours(-4));

        Assert.Equal("created", (await t.Flush(t.Sale("ATTR-5", open.Id))).Status);
        Assert.Equal("failed", (await t.Flush(t.Sale("ATTR-5", longGone.Id))).Status);
    }

    [Fact]
    public async Task Batch_attribution_rejects_other_store_inactive_and_non_pos_users()
    {
        var t = new Attribution("ATTR-6");
        var now = DateTime.UtcNow;
        var otherStore = t.AddUser(storeId: Guid.NewGuid());
        var inactive = t.AddUser(active: false);
        var merch = t.AddUser(role: AppRoles.Merchandiser);
        foreach (var u in new[] { otherStore, inactive, merch })
            t.AddSession(u.Id, now.AddHours(-2)); // even with a session row, the user checks fail

        foreach (var u in new[] { otherStore.Id, inactive.Id, merch.Id, Guid.NewGuid() /* unknown */ })
        {
            var item = await t.Flush(t.Sale("ATTR-6", u, now.AddMinutes(-30)));
            Assert.Equal("failed", item.Status);
            Assert.Equal(403, item.ErrorStatusCode);
        }

        Assert.Empty(t.Pos.Transactions);
    }

    [Fact]
    public async Task Batch_attribution_rejects_future_and_too_old_OccurredAt()
    {
        var t = new Attribution("ATTR-7");
        var a = t.AddUser();
        var now = DateTime.UtcNow;
        t.AddSession(a.Id, now.AddDays(-30));

        var future = await t.Flush(t.Sale("ATTR-7", a.Id, now.AddMinutes(10)));
        var skewOk = await t.Flush(t.Sale("ATTR-7", a.Id, now.AddMinutes(3)));
        var tooOld = await t.Flush(t.Sale("ATTR-7", a.Id, now.AddDays(-15)));
        var oldButOk = await t.Flush(t.Sale("ATTR-7", a.Id, now.AddDays(-13)));

        Assert.Equal("failed", future.Status);
        Assert.Equal("created", skewOk.Status);
        Assert.Equal("failed", tooOld.Status);
        Assert.Equal("created", oldButOk.Status);
    }

    [Fact]
    public async Task Batch_attribution_needs_a_register_token()
    {
        var t = new Attribution("ATTR-8");
        var a = t.AddUser();
        t.AddSession(a.Id, DateTime.UtcNow.AddHours(-1));

        var (result, _, _) = await t.Svc.CreateSalesBatchAsync(
            TenantId, t.TokenCashier, new BatchSalesRequest([t.Sale("ATTR-8", a.Id)]), registerId: null);

        Assert.Equal("failed", result!.Results.Single().Status);
        Assert.Empty(t.Pos.Transactions);
    }

    [Fact]
    public async Task Single_sale_with_a_foreign_CashierId_is_400_and_own_id_is_fine_and_OccurredAt_is_ignored()
    {
        var t = new Attribution("ATTR-9");
        var someoneElse = t.AddUser();

        var foreign = await t.Svc.CreateSaleAsync(TenantId, t.TokenCashier,
            t.Sale("ATTR-9", cashier: someoneElse.Id), registerId: t.RegisterId);
        Assert.Equal(400, foreign.StatusCode);
        Assert.Empty(t.Pos.Transactions);

        var own = await t.Svc.CreateSaleAsync(TenantId, t.TokenCashier,
            t.Sale("ATTR-9", cashier: t.TokenCashier, at: DateTime.UtcNow.AddDays(-400)), registerId: t.RegisterId);
        Assert.Null(own.Error); // absurd OccurredAt is simply ignored here
        Assert.Equal(t.TokenCashier, t.Pos.Transactions.Single().CashierId);
    }

    [Fact]
    public async Task Replay_keeps_its_original_cashier_and_a_different_CashierId_is_a_mismatch()
    {
        var t = new Attribution("ATTR-10");
        var a = t.AddUser();
        var c = t.AddUser();
        var now = DateTime.UtcNow;
        t.AddSession(a.Id, now.AddHours(-3), now.AddHours(-1));
        t.AddSession(c.Id, now.AddHours(-3), now.AddHours(-1));
        var key = Guid.NewGuid();

        var first = await t.Flush(t.Sale("ATTR-10", a.Id, now.AddHours(-2), key));
        var sameReplay = await t.Flush(t.Sale("ATTR-10", a.Id, now.AddHours(-2), key));
        var otherCashierReplay = await t.Flush(t.Sale("ATTR-10", c.Id, now.AddHours(-2), key));

        Assert.Equal("created", first.Status);
        Assert.Equal("duplicate", sameReplay.Status);
        Assert.Equal(first.Sale!.TransactionId, sameReplay.Sale!.TransactionId);
        Assert.Equal("failed", otherCashierReplay.Status);
        Assert.Equal(409, otherCashierReplay.ErrorStatusCode);
        Assert.Single(t.Pos.Transactions);
        Assert.Equal(a.Id, t.Pos.Transactions[0].CashierId);
    }
}

// ── Promotion rules (promotion-rules.md, Phase 1) ──────────────────────────

file sealed class FakePromotionRepo : IPromotionRuleRepository
{
    public List<PublishedPromotionRuleRow> Published { get; } = [];
    public List<PromotionRuleApplication> Applications { get; } = [];

    public Task<IReadOnlyList<PublishedPromotionRuleRow>> GetPublishedAsync(Guid tenantId, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PublishedPromotionRuleRow>>(Published);

    public Task AddApplicationsAsync(IEnumerable<PromotionRuleApplication> applications, CancellationToken ct = default)
    {
        Applications.AddRange(applications);
        return Task.CompletedTask;
    }

    public Task<IReadOnlyList<PromotionRuleApplication>> GetApplicationsForTransactionAsync(Guid transactionId, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PromotionRuleApplication>>(Applications.Where(a => a.TransactionId == transactionId).ToList());

    public Task<PromotionRule?> GetByIdAsync(Guid id, CancellationToken ct = default) => Task.FromResult<PromotionRule?>(null);
    public Task<IReadOnlyList<PromotionRuleVersion>> GetVersionsAsync(Guid ruleId, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PromotionRuleVersion>>([]);
    public Task<IReadOnlyList<PromotionRule>> ListAsync(string? status, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PromotionRule>>([]);
    public Task<IReadOnlyList<PromotionRule>> GetEventRulesAsync(Guid tenantId, Guid eventId, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PromotionRule>>([]);
    public Task<IReadOnlyList<PromotionRuleVersion>> GetVersionsByIdsAsync(IEnumerable<Guid> ids, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PromotionRuleVersion>>([]);
    public Task RemoveVersionAsync(Guid versionId, CancellationToken ct = default) => Task.CompletedTask;
    public Task<T> ExecuteInTransactionAsync<T>(Func<Task<T>> work, CancellationToken ct = default) => work();
    public Task AddRuleAsync(PromotionRule rule, CancellationToken ct = default) => Task.CompletedTask;
    public Task AddVersionAsync(PromotionRuleVersion version, CancellationToken ct = default) => Task.CompletedTask;
    public Task SaveChangesAsync(CancellationToken ct = default) => Task.CompletedTask;

    public PublishedPromotionRuleRow Add(string name, string definitionJson)
    {
        var row = new PublishedPromotionRuleRow(Guid.NewGuid(), name, DateTime.UtcNow.AddDays(-1), Guid.NewGuid(), definitionJson);
        Published.Add(row);
        return row;
    }
}

file sealed class PromoCtx
{
    public FakePosRepo Pos { get; } = new();
    public FakeStockRepo Stock { get; } = new();
    public FakeCatalogRepo Catalog { get; } = new();
    public FakeLoyaltyRepo Loyalty { get; } = new();
    public FakePromotionRepo Promotions { get; } = new();
    public PosShift Shift { get; }

    public PromoCtx(Guid? register = null)
    {
        Shift = new PosShift { TenantId = PosServiceTestsIds.TenantId, StoreId = PosServiceTestsIds.StoreId, RegisterId = register };
        Pos.Shifts.Add(Shift);
    }

    public Item AddProduct(string barcode, decimal price)
    {
        var p = new Item { Id = Guid.NewGuid(), TenantId = PosServiceTestsIds.TenantId, Barcodes = [barcode], Name = "P-" + barcode, PriceRetail = price };
        Catalog.Products.Add(p);
        return p;
    }

    public ProductStock AddBatch(Guid productId, decimal qty, int days)
    {
        var b = new ProductStock
        {
            Id = Guid.NewGuid(), TenantId = PosServiceTestsIds.TenantId, ProductId = productId, StoreId = PosServiceTestsIds.StoreId,
            Quantity = qty, QuantityInitial = qty,
            ExpiryDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(days)), Status = "safe",
        };
        Stock.Batches.Add(b);
        return b;
    }

    public CheckedPricingShadow Shadow { get; } = new();
    public PosService Service(bool withPromotions = true, ILocationRepository? locations = null, IPricingShadow? observer = null,
        IPosBenefitProofs? benefits = null, IFiscalService? fiscal = null)
    {
        Pos.ValidateShadow = observer == null ? Shadow.AssertMatched : null;
        return new(Pos, Stock, Catalog, new FakeDiscountRepo(), new FakeFiscalFactory(fiscal ?? new NoopFiscalService()),
            Loyalty, new FakeCustomerRepo(), NullLogger<PosService>.Instance,
            promotions: withPromotions ? Promotions : null, locations: locations, pricingShadow: observer ?? Shadow,
            benefitProofs: benefits);
    }

    public static (LoyaltyMembership Membership, PromoCtx T, Item Product) WithTier(decimal tierPercent, Guid? register = null)
    {
        var t = new PromoCtx(register);
        var product = t.AddProduct("TIERPROMO", 100m);
        t.AddBatch(product.Id, 10m, days: 10);
        var tier = new LoyaltyTierDefinition
        {
            TenantId = PosServiceTestsIds.TenantId, Name = "Gold", SortOrder = 1, AccrualMultiplier = 0m, DiscountPercent = tierPercent,
        };
        var membership = new LoyaltyMembership
        {
            TenantId = PosServiceTestsIds.TenantId, Balance = 0m, Status = LoyaltyMembershipStatus.Active,
            CurrentTierId = tier.Id, CurrentTier = tier,
        };
        t.Loyalty.Memberships.Add(membership);
        t.Loyalty.Settings.Add(new LoyaltyProgramSettings { TenantId = PosServiceTestsIds.TenantId, IsEnabled = true, AccrualRatePercent = 0m });
        return (membership, t, product);
    }

    public PosTransaction SingleTx => Pos.Transactions.Single();
    public IReadOnlyList<StockEvent> Events => Pos.Events;
}

public sealed class PosServicePromotionTests
{
    private static readonly Guid TenantId = PosServiceTestsIds.TenantId;
    private static readonly Guid StoreId = PosServiceTestsIds.StoreId;
    private static readonly Guid CashierId = Guid.NewGuid();

    [Theory]
    [InlineData(false, 0, 70, 37.5, 87.5)]
    [InlineData(true, 0, 56, 30, 70)]
    [InlineData(false, 35, 65, 0, 81.25)]
    [InlineData(false, 30, 70, 0, 87.5)]
    [InlineData(true, 35, 56, 30, 70)]
    public async Task Better_price_wins_with_exact_weighted_amounts_promotion_attribution_and_fiscal_price(
        bool stack, int promoPercent, decimal finalPrice, decimal benefitAmount, decimal gross)
    {
        var register = Guid.NewGuid();
        var (member, t, product) = PromoCtx.WithTier(20, register);
        product.VatRate = 20;
        member.CurrentTier!.AccrualMultiplier = 10;
        var rule = promoPercent > 0 ? t.Promotions.Add("Promo", PercentOff(product.Id, promoPercent)) : null;
        var identity = new PosBenefitIdentity(Guid.NewGuid(), "0001", "Benefit")
            { DiscountPercent = 30, StackWithLoyaltyDiscount = stack };
        var proofs = Substitute.For<IPosBenefitProofs>();
        proofs.Read("proof", TenantId, StoreId, register, Arg.Any<DateTime>()).Returns(identity);
        var fiscal = Substitute.For<IFiscalService>();
        fiscal.CreateReceiptAsync(Arg.Any<FiscalReceiptRequest>(), Arg.Any<CancellationToken>())
            .Returns(new FiscalReceiptResult(null, FiscalReceiptStatus.Done, "FN", null, gross, null));
        var request = new CreateSaleRequest(t.Shift.Id, [new("TIERPROMO", 1.25m)], "Card", gross,
            ClientTransactionId: Guid.NewGuid(), LoyaltyMembershipId: member.Id, BenefitProof: "proof");
        var service = t.Service(benefits: proofs, fiscal: fiscal);

        var (dto, error, _) = await service.CreateSaleAsync(TenantId, CashierId, request, registerId: register);
        Assert.Null(error);
        Assert.Equal(gross, dto!.Subtotal);
        Assert.Equal(benefitAmount, dto.BenefitDiscountAmount);
        Assert.Equal(CompatibilityBasket.Money(gross * 0.1m * t.Loyalty.Settings.Single().BonusUnitsPerCurrencyUnit), dto.LoyaltyAccrued);
        var item = Assert.Single(t.SingleTx.Items);
        Assert.Equal(finalPrice, item.PriceFinal);
        Assert.Equal(100 - finalPrice, item.DiscountAmount);
        Assert.Equal(gross, item.LineTotal);
        Assert.Equal(CompatibilityBasket.Money(gross / 6), item.VatAmount);
        Assert.Equal(benefitAmount == 0 ? rule!.RuleId : null, item.PromotionRuleId);
        Assert.Equal(benefitAmount == 0 ? 1 : 0, t.Promotions.Applications.Count);
        await fiscal.Received(1).CreateReceiptAsync(Arg.Is<FiscalReceiptRequest>(r =>
            r.Items.Single().UnitPrice == finalPrice && r.Payments.Single().Amount == gross), Arg.Any<CancellationToken>());
        Assert.Equal("matched", Assert.Single(t.Shadow.Reports).Outcome);
        var replay = await service.CreateSaleAsync(TenantId, CashierId, request, registerId: register);
        Assert.Equal(dto.BenefitDiscountAmount, replay.Sale!.BenefitDiscountAmount);
    }

    [Fact]
    public async Task Anonymous_benefit_prices_the_paid_bundle_units_and_preserves_the_cheaper_gift()
    {
        var register = Guid.NewGuid();
        var t = new PromoCtx(register);
        var product = t.AddProduct("BUNDLE", 100);
        t.AddBatch(product.Id, 20, 5);
        var gift = t.Promotions.Add("2+1", TwoPlusOne(product.Id));
        var proofs = Substitute.For<IPosBenefitProofs>();
        proofs.Read("proof", TenantId, StoreId, register, Arg.Any<DateTime>()).Returns(
            new PosBenefitIdentity(Guid.NewGuid(), "0001", "Benefit") { DiscountPercent = 30 });
        var service = t.Service(benefits: proofs);
        var request = new CreateSaleRequest(t.Shift.Id, [new("BUNDLE", 3)], "Card", 140.01m,
            ClientTransactionId: Guid.NewGuid(), BenefitProof: "proof");
        var (sale, error, _) = await service.CreateSaleAsync(TenantId, CashierId, request, registerId: register);
        Assert.Null(error);
        Assert.Equal(60m, sale!.BenefitDiscountAmount);
        Assert.Equal(140.01m, sale.Subtotal);
        Assert.Equal(2, sale.Items.Count);
        Assert.Null(sale.Items[0].PromotionRuleId);
        Assert.Equal(gift.RuleId, sale.Items[1].PromotionRuleId);
        var application = Assert.Single(t.Promotions.Applications);
        Assert.Equal(99.99m, application.DiscountAmount);
        Assert.Equal(1, application.Units);
        Assert.Equal("matched", Assert.Single(t.Shadow.Reports).Outcome);
        Assert.Equal(60m, (await service.CreateSaleAsync(TenantId, CashierId, request, registerId: register)).Sale!.BenefitDiscountAmount);
    }

    private static string TwoPlusOne(Guid itemId) =>
        $$$"""{"type":"buy_n_get_m","targets":{"itemIds":["{{{itemId}}}"]},"params":{"buyQty":2,"getQty":1,"getPrice":0.01}}""";

    private static string PercentOff(Guid itemId, decimal percent) =>
        $$$"""{"type":"percent_off","targets":{"itemIds":["{{{itemId}}}"]},"params":{"percent":{{{percent.ToString(System.Globalization.CultureInfo.InvariantCulture)}}}}}""";

    [Fact]
    public async Task Pricing_shadow_marks_malformed_published_rules_invalid_without_rejecting_the_sale()
    {
        var t = new PromoCtx(); var product = t.AddProduct("SHADOW-BAD-RULE", 100); t.AddBatch(product.Id, 10, days: 10);
        t.Promotions.Add("Bad synthetic definition", "{");
        var observer = new PricingShadow(true, new HashSet<(Guid, Guid)> { (TenantId, StoreId) });
        var r = await t.Service(observer: observer).CreateSaleAsync(TenantId, CashierId,
            new(t.Shift.Id, [new("SHADOW-BAD-RULE", 1)], "Cash", 100));
        Assert.Null(r.Error); Assert.Equal(100, r.Sale!.Subtotal); Assert.Equal(1, observer.Counts.Invalid);
        Assert.Equal(0, observer.Counts.Matched); Assert.Empty(t.Promotions.Applications);
    }

    [Fact]
    public async Task Two_plus_one_splits_the_line_into_sub_lines_keeps_FEFO_logs_and_replays_idempotently()
    {
        var t = new PromoCtx();
        var product = t.AddProduct("PROMO-21", 30m);
        var early = t.AddBatch(product.Id, 2m, days: 5);
        var late = t.AddBatch(product.Id, 10m, days: 30);
        var rule = t.Promotions.Add("2+1", TwoPlusOne(product.Id));
        var svc = t.Service();
        var request = new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("PROMO-21", 3)], "Cash", 100m,
            ClientTransactionId: Guid.NewGuid());

        var (sale, error, _) = await svc.CreateSaleAsync(TenantId, CashierId, request);

        Assert.Null(error);
        Assert.Equal(60.01m, sale!.Subtotal);
        Assert.Equal(39.99m, sale.Change);
        var tx = t.SingleTx;
        Assert.Equal(60.01m, tx.TotalAmount);
        Assert.Equal(tx.TotalAmount, tx.Items.Sum(i => Math.Round(i.PriceFinal * i.Quantity, 2)));
        Assert.Equal(2, tx.Items.Count);

        var regular = tx.Items.ElementAt(0);
        Assert.Equal((2m, 30m, 0m, 30m), (regular.Quantity, regular.PriceRetail, regular.DiscountAmount, regular.PriceFinal));
        Assert.Null(regular.PromotionRuleId);
        Assert.Equal(early.Id, regular.ProductStockId);

        var promo = tx.Items.ElementAt(1);
        Assert.Equal((1m, 30m, 29.99m, 0.01m), (promo.Quantity, promo.PriceRetail, promo.DiscountAmount, promo.PriceFinal));
        Assert.Equal(rule.RuleId, promo.PromotionRuleId);
        Assert.Equal("2+1", promo.PromotionLabel);
        Assert.Equal(late.Id, promo.ProductStockId); // 3rd unit came from the later batch

        // FEFO for the total quantity: 2 from the early batch, 1 from the later one.
        Assert.Equal(0m, early.Quantity);
        Assert.Equal(9m, late.Quantity);
        Assert.Equal([-2m, -1m], t.Events.Select(e => e.QuantityDelta).ToArray());

        Assert.Equal(new[] { "2+1" }, sale.Items.Where(i => i.PromotionLabel is not null).Select(i => i.PromotionLabel!).ToArray());

        var app = Assert.Single(t.Promotions.Applications);
        Assert.Equal((rule.RuleId, rule.VersionId, tx.Id, StoreId), (app.RuleId, app.VersionId, app.TransactionId, app.StoreId));
        Assert.Equal(1m, app.Units);
        Assert.Equal(29.99m, app.DiscountAmount);

        // Idempotent replay: the same request (1 line) matches the stored 2 sub-lines.
        var (again, againError, _) = await svc.CreateSaleAsync(TenantId, CashierId, request);
        Assert.Null(againError);
        Assert.Equal(sale.TransactionId, again!.TransactionId);
        Assert.Equal(60.01m, again.Subtotal);
        Assert.Single(t.Pos.Transactions);
        Assert.Single(t.Promotions.Applications);
        Assert.Equal(9m, late.Quantity);

        var batch = await svc.CreateSalesBatchAsync(TenantId, CashierId, new BatchSalesRequest([request]));
        Assert.Equal("duplicate", Assert.Single(batch.Result!.Results).Status);

        // A replay with another quantity is still a conflict.
        var (_, conflictError, conflictStatus) = await svc.CreateSaleAsync(TenantId, CashierId,
            request with { Items = [new SaleItemRequest("PROMO-21", 4)] });
        Assert.NotNull(conflictError);
        Assert.Equal(409, conflictStatus);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Sale_without_applicable_rules_is_identical_to_the_legacy_path(bool withRules)
    {
        var t = new PromoCtx();
        var product = t.AddProduct("PLAIN", 12.35m);
        t.AddBatch(product.Id, 10m, days: 10);
        if (withRules)
        {
            t.Promotions.Add("other item", PercentOff(Guid.NewGuid(), 50m));
            t.Promotions.Add("other store", $$$"""{"type":"percent_off","targets":{"itemIds":["{{{product.Id}}}"]},"params":{"percent":50},"scope":{"storeIds":["{{{Guid.NewGuid()}}}"]}}""");
            t.Promotions.Add("expired", $$$"""{"type":"percent_off","targets":{"itemIds":["{{{product.Id}}}"]},"params":{"percent":50},"scope":{"validTo":"2020-01-01T00:00:00Z"}}""");
            t.Promotions.Add("2+1 needs 3", TwoPlusOne(product.Id));
            t.Promotions.Add("broken json", "{oops");
        }

        var diagnostics = new PricingShadow(true, new HashSet<(Guid, Guid)> { (TenantId, StoreId) });
        var (sale, error, _) = await t.Service(withPromotions: withRules, observer: diagnostics).CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("PLAIN", 2)], "Card", 24.70m));

        Assert.Null(error);
        var item = Assert.Single(t.SingleTx.Items);
        Assert.Equal((2m, 12.35m, 0m, 12.35m), (item.Quantity, item.PriceRetail, item.DiscountAmount, item.PriceFinal));
        Assert.Null(item.PromotionRuleId);
        Assert.Null(item.PromotionLabel);
        Assert.Equal(24.70m, t.SingleTx.TotalAmount);
        Assert.Equal(4.12m, t.SingleTx.TaxAmount);
        Assert.Equal(withRules ? 1 : 0, diagnostics.Counts.Invalid);
        Assert.Equal(withRules ? 0 : 1, diagnostics.Counts.Matched);
        Assert.Equal(24.70m, sale!.Subtotal);
        Assert.Empty(t.Promotions.Applications);
    }

    [Fact]
    public async Task Loyalty_tier_competes_with_a_promo_and_the_cheaper_one_wins_without_stacking()
    {
        // Tier 25% vs promo 10%: tier wins, line priced exactly like the legacy tier path.
        var (m1, t1, p1) = PromoCtx.WithTier(25m);
        t1.Promotions.Add("-10%", PercentOff(p1.Id, 10m));
        var (s1, e1, _) = await t1.Service().CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(t1.Shift.Id, [new SaleItemRequest("TIERPROMO", 1)], "Cash", 100m, LoyaltyMembershipId: m1.Id));
        Assert.Null(e1);
        var i1 = Assert.Single(t1.SingleTx.Items);
        Assert.Equal((25m, 75m), (i1.DiscountAmount, i1.PriceFinal));
        Assert.Null(i1.PromotionRuleId);
        Assert.Equal(75m, s1!.Subtotal);
        Assert.Empty(t1.Promotions.Applications);

        // Tier 25% vs promo 30%: promo wins, the tier is NOT added on top (70, not 45).
        var (m2, t2, p2) = PromoCtx.WithTier(25m);
        var rule = t2.Promotions.Add("-30%", PercentOff(p2.Id, 30m));
        var (s2, e2, _) = await t2.Service().CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(t2.Shift.Id, [new SaleItemRequest("TIERPROMO", 1)], "Cash", 100m, LoyaltyMembershipId: m2.Id));
        Assert.Null(e2);
        var i2 = Assert.Single(t2.SingleTx.Items);
        Assert.Equal((30m, 70m), (i2.DiscountAmount, i2.PriceFinal));
        Assert.Equal(rule.RuleId, i2.PromotionRuleId);
        Assert.Equal(70m, s2!.Subtotal);
        Assert.Equal(30m, Assert.Single(t2.Promotions.Applications).DiscountAmount);
    }

    [Fact]
    public async Task Loyalty_only_rule_needs_a_membership()
    {
        var t = new PromoCtx();
        var product = t.AddProduct("MEMBERS", 50m);
        t.AddBatch(product.Id, 10m, days: 10);
        t.Promotions.Add("members", $$$"""{"type":"percent_off","targets":{"itemIds":["{{{product.Id}}}"]},"params":{"percent":20},"audience":{"kind":"loyalty_member"}}""");

        var (sale, error, _) = await t.Service().CreateSaleAsync(TenantId, CashierId,
            new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("MEMBERS", 1)], "Cash", 50m));

        Assert.Null(error);
        Assert.Equal(50m, sale!.Subtotal);
        Assert.Null(Assert.Single(t.SingleTx.Items).PromotionRuleId);
    }

    [Fact]
    public async Task Loyalty_member_rule_fires_with_a_membership_and_tier_rule_only_for_matching_tier()
    {
        async Task<decimal> Sell(string audience, bool withMembership)
        {
            var (m, t, p) = PromoCtx.WithTier(0m);
            var def = "{\"type\":\"percent_off\",\"targets\":{\"itemIds\":[\"" + p.Id + "\"]},\"params\":{\"percent\":20},\"audience\":"
                + audience.Replace("TIER", m.CurrentTierId!.Value.ToString()) + "}";
            t.Promotions.Add("aud", def);
            var (sale, error, _) = await t.Service().CreateSaleAsync(TenantId, CashierId,
                new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("TIERPROMO", 1)], "Cash", 100m,
                    LoyaltyMembershipId: withMembership ? m.Id : null));
            Assert.Null(error);
            return sale!.Subtotal;
        }

        var member = "{\"kind\":\"loyalty_member\"}";
        Assert.Equal(100m, await Sell(member, false));
        Assert.Equal(80m, await Sell(member, true));

        var matching = "{\"kind\":\"loyalty_tier\",\"tierIds\":[\"TIER\"]}";
        var other = "{\"kind\":\"loyalty_tier\",\"tierIds\":[\"" + Guid.NewGuid() + "\"]}";
        Assert.Equal(80m, await Sell(matching, true));
        Assert.Equal(100m, await Sell(other, true));
        Assert.Equal(100m, await Sell(matching, false));
    }

    [Fact]
    public async Task Sale_evaluates_rule_time_windows_in_the_store_time_zone()
    {
        // Pacific/Kiritimati is UTC+14: a window around ITS current local hour is never open in UTC.
        var zone = "Pacific/Kiritimati";
        var tz = TimeZoneInfo.FindSystemTimeZoneById(zone);
        var h = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, tz).Hour;
        var from = $"{h:00}:00";
        var to = $"{(h + 2) % 24:00}:00";

        async Task<decimal> Sell(bool withZone)
        {
            var t = new PromoCtx();
            var product = t.AddProduct("TZ-WIN", 50m);
            t.AddBatch(product.Id, 10m, days: 10);
            t.Promotions.Add("window", "{\"type\":\"percent_off\",\"targets\":{\"itemIds\":[\"" + product.Id + "\"]},\"params\":{\"percent\":20},\"scope\":{\"timeFrom\":\"" + from + "\",\"timeTo\":\"" + to + "\"}}");
            var locations = Substitute.For<ILocationRepository>();
            locations.GetByIdAsync(StoreId, Arg.Any<CancellationToken>())
                .Returns(new Location { Id = StoreId, TenantId = TenantId, Name = "S", TimeZone = zone });
            var (sale, error, _) = await t.Service(locations: withZone ? locations : null).CreateSaleAsync(TenantId, CashierId,
                new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("TZ-WIN", 1)], "Cash", 50m));
            Assert.Null(error);
            return sale!.Subtotal;
        }

        Assert.Equal(40m, await Sell(true));
        Assert.Equal(50m, await Sell(false));
    }

    [Fact]
    public async Task Batch_sale_is_priced_at_its_OccurredAt()
    {
        var t = new PromoCtx();
        var product = t.AddProduct("WINDOW", 40m);
        t.AddBatch(product.Id, 10m, days: 10);
        var end = DateTime.UtcNow.AddHours(-1);
        t.Promotions.Add("ended an hour ago", $$$"""{"type":"percent_off","targets":{"itemIds":["{{{product.Id}}}"]},"params":{"percent":50},"scope":{"validTo":"{{{end:O}}}"}}""");

        var during = new CreateSaleRequest(t.Shift.Id, [new SaleItemRequest("WINDOW", 1)], "Cash", 40m,
            ClientTransactionId: Guid.NewGuid(), OccurredAt: end.AddMinutes(-30));
        var after = during with { ClientTransactionId = Guid.NewGuid(), OccurredAt = DateTime.UtcNow.AddMinutes(-1) };

        var batch = await t.Service().CreateSalesBatchAsync(TenantId, CashierId, new BatchSalesRequest([during, after]));

        Assert.Equal(["created", "created"], batch.Result!.Results.Select(r => r.Status).ToArray());
        Assert.Equal(20m, batch.Result.Results[0].Sale!.Subtotal);
        Assert.Equal(40m, batch.Result.Results[1].Sale!.Subtotal);
    }
}


file sealed class OfflinePromoContext
    {
        public readonly Guid Register = Guid.NewGuid(), Cashier = Guid.NewGuid();
        public readonly Seeded Seed;
        public readonly FakePromotionRepo Rules = new();
        public readonly ShelfGuard.Infrastructure.Services.PosPromotionSnapshots Proof = PosPromotionSnapshotTests.Service();
        public readonly ShelfGuard.Infrastructure.Services.PosPriceSnapshots Prices = new(new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Jwt:Secret"] = "synthetic-promotions-key-0123456789012345" }).Build());
        public readonly PosService Service;
        public readonly CreateSaleRequest Request;
        public readonly PublishedPromotionRuleRow Original;
        public OfflinePromoContext(bool empty = false, string? zone = null, string? json = null, DateTime? soldAt = null, DateTime? issuedAt = null)
        {
            Seed = SaleSeeder.Seed("OFFLINE-PROMO", 50, Register);
            var product = Seed.Catalog.Products.Single(); var at = soldAt ?? DateTime.UtcNow.AddMinutes(-1);
            Original = Rules.Add("Original -10%", json ?? $$$"""{"type":"percent_off","targets":{"itemIds":["{{{product.Id}}}"]},"params":{"percent":10}}""");
            if (empty) Rules.Published.Clear();
            var lease = Proof.Issue(PosServiceTestsIds.TenantId, PosServiceTestsIds.StoreId, Register, zone, Rules.Published, issuedAt ?? at)!;
            var price = Prices.Issue(new CatalogSyncRow(product.Id, product.Name, product.Barcodes.ToArray(), 10, 0, "pcs", true,
                at, TenantId: product.TenantId), issuedAt ?? at);
            var registers = Substitute.For<ICashRegisterRepository>();
            registers.HadSessionAtAsync(default, default, default, default, default).ReturnsForAnyArgs(true);
            Service = new PosService(Seed.Pos, Seed.Stock, Seed.Catalog, new FakeDiscountRepo(),
                new FakeFiscalFactory(new NoopFiscalService()), new FakeLoyaltyRepo(), new FakeCustomerRepo(),
                NullLogger<PosService>.Instance, registers: registers, promotions: Rules, priceSnapshots: Prices,
                promotionSnapshots: Proof);
            Request = new(Seed.Shift.Id, [new("OFFLINE-PROMO", 1, price.Token)], "Cash", 20,
                ClientTransactionId: Guid.NewGuid(), OccurredAt: at, ExpectedTotal: empty ? 10 : 9,
                PromotionSnapshot: lease.Token, ExpectedPriceSegments: [new(0, 1, empty ? 10 : 9,
                    empty ? null : Original.RuleId, empty ? null : Original.VersionId)]);
        }
        public async Task<BatchSaleItemResultDto> Flush(CreateSaleRequest? request = null)
        {
            var (result, error, _) = await Service.CreateSalesBatchAsync(PosServiceTestsIds.TenantId, Cashier,
                new([request ?? Request]), registerId: Register);
            Assert.Null(error); return Assert.Single(result!.Results);
        }
    }


public sealed class PosOfflinePromotionProofTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Lease_keeps_original_version_after_republish_or_pause_and_replay_is_bound(bool pause)
    {
        var t = new OfflinePromoContext();
        t.Rules.Published.Clear();
        if (!pause) t.Rules.Add("New -50%", "{\"type\":\"percent_off\",\"params\":{\"percent\":50}}");
        var first = await t.Flush();
        Assert.Equal("created", first.Status); Assert.Equal(9, first.Sale!.Subtotal);
        Assert.Equal(t.Original.VersionId, Assert.Single(t.Rules.Applications).VersionId);
        var duplicate = await t.Flush(); Assert.Equal("duplicate", duplicate.Status);
        Assert.Equal(first.Sale.TransactionId, duplicate.Sale!.TransactionId);
        Assert.Single(t.Seed.Pos.Transactions); Assert.Equal(49, t.Seed.Batch.Quantity);
        foreach (var altered in new[] {
            t.Request with { PromotionSnapshot = null },
            t.Request with { ExpectedPriceSegments = [new(0, 1, 9, t.Original.RuleId, Guid.NewGuid())] },
            t.Request with { OccurredAt = t.Request.OccurredAt!.Value.AddSeconds(1) },
            t.Request with { LoyaltyMembershipId = Guid.NewGuid() }
        }) Assert.Equal(409, (await t.Flush(altered)).ErrorStatusCode);
        Assert.Equal(49, t.Seed.Batch.Quantity);
    }

    [Fact]
    public async Task Empty_lease_stays_empty_when_an_action_is_published_later()
    {
        var t = new OfflinePromoContext(empty: true);
        t.Rules.Add("New promotion", "{\"type\":\"percent_off\",\"params\":{\"percent\":50}}");
        var result = await t.Flush(); Assert.Equal("created", result.Status); Assert.Equal(10, result.Sale!.Subtotal);
        Assert.Empty(t.Rules.Applications);
    }

    [Theory]
    [InlineData("version")]
    [InlineData("quantity")]
    [InlineData("proof")]
    [InlineData("segments")]
    [InlineData("line")]
    public async Task Same_total_but_wrong_segments_or_proof_is_rejected_before_stock_changes(string kind)
    {
        var t = new OfflinePromoContext();
        var altered = kind switch {
            "version" => t.Request with { ExpectedPriceSegments = [new(0, 1, 9, t.Original.RuleId, Guid.NewGuid())] },
            "quantity" => t.Request with { ExpectedPriceSegments = [new(0, 2, 4.5m, t.Original.RuleId, t.Original.VersionId)] },
            "proof" => t.Request with { PromotionSnapshot = "pr1.invalid" },
            "line" => t.Request with { ExpectedPriceSegments = [new(1, 1, 9, t.Original.RuleId, t.Original.VersionId)] },
            _ => t.Request with { ExpectedPriceSegments = null }
        };
        var result = await t.Flush(altered); Assert.Equal("failed", result.Status);
        Assert.True(result.ErrorStatusCode is 400 or 409); Assert.Empty(t.Seed.Pos.Transactions);
        Assert.Equal(0, t.Seed.Pos.SaveCount); Assert.Equal(50, t.Seed.Batch.Quantity); Assert.Empty(t.Seed.Pos.Events);
    }

    [Fact]
    public async Task Legacy_pending_receipt_without_new_fields_keeps_original_protocol()
    {
        var t = new OfflinePromoContext();
        var legacy = t.Request with { PromotionSnapshot = null, ExpectedPriceSegments = null };
        var created = await t.Flush(legacy); Assert.Equal("created", created.Status);
        Assert.Equal("duplicate", (await t.Flush(legacy)).Status);
    }

    [Fact]
    public async Task Lease_expired_at_sync_still_accepts_a_sale_made_inside_its_validity()
    {
        var t = new OfflinePromoContext(soldAt: DateTime.UtcNow.AddDays(-10), issuedAt: DateTime.UtcNow.AddDays(-20));
        var result = await t.Flush(); Assert.Equal("created", result.Status);
        Assert.Equal("duplicate", (await t.Flush()).Status); Assert.Equal(49, t.Seed.Batch.Quantity);
    }

    [Fact]
    public async Task Signed_rule_still_has_to_satisfy_its_conditions_at_sale_time()
    {
        var t = new OfflinePromoContext(json: "{\"type\":\"percent_off\",\"params\":{\"percent\":10},\"scope\":{\"validFrom\":\"2100-01-01T00:00:00Z\"}}");
        var result = await t.Flush(); Assert.Equal(409, result.ErrorStatusCode);
        Assert.Empty(t.Seed.Pos.Transactions); Assert.Equal(50, t.Seed.Batch.Quantity);
    }
}


public sealed class PosAcceptedLoyaltyArchiveTests
{
    [Fact]
    public async Task Accepted_tier_bonus_settings_pre_balance_rewards_and_post_balance_survive_live_changes()
    {
        var (member, t, item) = PromoCtx.WithTier(25);
        var settings = t.Loyalty.Settings.Single(); settings.FirstPurchaseRewardEnabled = true;
        settings.FirstPurchaseRewardAmount = 5; settings.BonusLifetimeEnabled = true; settings.BonusLifetimeDays = 42;
        var result = await t.Service().CreateSaleAsync(PosServiceTestsIds.TenantId, Guid.NewGuid(),
            new(t.Shift.Id, [new("TIERPROMO", 1)], "Cash", 100, LoyaltyMembershipId: member.Id));
        Assert.Null(result.Error); var snapshot = t.SingleTx.PricingSnapshot!;
        var d = System.Text.Json.JsonSerializer.Deserialize<PricingArchivedDecision>(snapshot.Payload,
            new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!;
        Assert.Equal(25, d.Loyalty!.TierPercent); Assert.Equal(0, d.Loyalty.Balance);
        Assert.Equal(5, d.BalanceAfter); Assert.True(d.FirstPurchaseEligible);
        Assert.Equal(42, d.LoyaltySource!.BonusLifetimeDays); Assert.Equal(5, d.LoyaltySource.FirstPurchaseRewardAmount);
        Assert.Equal(75, d.Result.Paid); Assert.Equal(5, d.BonusEffects.Single().Amount);
        Assert.NotNull(d.BonusEffects.Single().ExpiresAt);
        settings.FirstPurchaseRewardAmount = 999; member.Balance = 999; member.CurrentTier!.DiscountPercent = 0;
        Assert.Equal(snapshot.ContentHash, PosPricingCapture.Hash(snapshot.Payload));
        Assert.Equal(5, d.BalanceAfter); Assert.Equal(25, d.Loyalty.TierPercent);
    }
}


file sealed class CertifiedLoyaltyContext
{
    public readonly Guid Register = Guid.NewGuid(), Cashier = Guid.NewGuid();
    public readonly Seeded Seed;
    public readonly FakeLoyaltyRepo Loyalty = new();
    public readonly FakeCustomerRepo Customers = new();
    public readonly IPhysicalLoyaltyCards PhysicalCards = Substitute.For<IPhysicalLoyaltyCards>();
    public readonly ShelfGuard.Infrastructure.Services.PosLoyaltySnapshots Proofs = PosLoyaltySnapshotTests.Service();
    public readonly LoyaltyMembership Member;
    public readonly LoyaltyProgramSettings Settings;
    public readonly PosService Service;
    public readonly CreateSaleRequest Request;
    public CertifiedLoyaltyContext(bool firstReward = false)
    {
        Seed = SaleSeeder.Seed("CERTIFIED-LOYALTY", 50, Register);
        var product = Seed.Catalog.Products.Single(); product.PriceRetail = 100;
        var tier = new LoyaltyTierDefinition { TenantId = product.TenantId, DiscountPercent = 25, AccrualMultiplier = firstReward ? 0 : 10 };
        Member = new() { TenantId = product.TenantId, CurrentTierId = tier.Id, CurrentTier = tier, Balance = 200 };
        Settings = new() { TenantId = product.TenantId, BonusUnitsPerCurrencyUnit = 100,
            FirstPurchaseRewardEnabled = firstReward, FirstPurchaseRewardAmount = 5 };
        Loyalty.Memberships.Add(Member); Loyalty.Settings.Add(Settings);
        var at = DateTime.UtcNow.AddMinutes(-1);
        var quote = Proofs.Issue(product.TenantId, Seed.Shift.StoreId, Register, Member.Id, null,
            PosLoyaltyTerms.From(Member, Settings, false), at, PosLoyaltyIdentification.MobileQr)!;
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> {
            ["Jwt:Secret"] = "synthetic-certified-loyalty-base-0123456789" }).Build();
        var prices = new ShelfGuard.Infrastructure.Services.PosPriceSnapshots(config);
        var promos = new ShelfGuard.Infrastructure.Services.PosPromotionSnapshots(config);
        var price = prices.Issue(new CatalogSyncRow(product.Id, product.Name, product.Barcodes.ToArray(), 100, 0, "pcs", true,
            at, TenantId: product.TenantId), at);
        var rules = promos.Issue(product.TenantId, Seed.Shift.StoreId, Register, null, [], at)!;
        var registers = Substitute.For<ICashRegisterRepository>();
        registers.HadSessionAtAsync(default, default, default, default, default).ReturnsForAnyArgs(true);
        Service = new(Seed.Pos, Seed.Stock, Seed.Catalog, new FakeDiscountRepo(), new FakeFiscalFactory(new NoopFiscalService()),
            Loyalty, Customers, NullLogger<PosService>.Instance, registers: registers, promotions: new FakePromotionRepo(),
            priceSnapshots: prices, promotionSnapshots: promos, loyaltySnapshots: Proofs, physicalCards: PhysicalCards,
            benefitProofs: Proofs);
        Request = new(Seed.Shift.Id, [new("CERTIFIED-LOYALTY", 1, "lc1." + price.Token)], "Cash", 100,
            LoyaltyMembershipId: Member.Id, RedeemAmount: firstReward ? 0 : 100,
            ClientTransactionId: Guid.NewGuid(), OccurredAt: at, ExpectedTotal: firstReward ? 75 : 74,
            PromotionSnapshot: rules.Token, ExpectedPriceSegments: [new(0, 1, 75)], LoyaltySnapshot: quote.Token);
    }
    public async Task<BatchSaleItemResultDto> Flush(CreateSaleRequest? request = null)
    {
        var (result, error, _) = await Service.CreateSalesBatchAsync(Seed.Shift.TenantId, Cashier, new([request ?? Request]), registerId: Register);
        Assert.Null(error); return Assert.Single(result!.Results);
    }
}

public sealed class CertifiedLoyaltySaleTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Discount_and_customer_share_the_certified_receipt_without_cashback_or_first_purchase_reward(bool redeem)
    {
        var c = new CertifiedLoyaltyContext();
        var at = c.Request.OccurredAt!.Value;
        var tenant = c.Seed.Shift.TenantId;
        var customer = new Customer { TenantId = tenant, Name = "Марія" };
        c.Customers.Customers.Add(customer);
        c.Member.CustomerId = customer.Id;
        c.Settings.FirstPurchaseRewardEnabled = true;
        var loyalty = c.Proofs.Issue(tenant, c.Seed.Shift.StoreId, c.Register, c.Member.Id, customer.Id,
            PosLoyaltyTerms.From(c.Member, c.Settings, false), at, PosLoyaltyIdentification.MobileQr)!;
        var benefit = new PosBenefitIdentity(Guid.NewGuid(), "054455", "Пенсійна знижка")
            { DiscountPercent = 40, AllowBonusAccrual = false };
        var proof = ((IPosBenefitProofs)c.Proofs).Issue(new(tenant, c.Seed.Shift.StoreId, c.Register, benefit, at, null, at.AddSeconds(1)));
        var redeemAmount = redeem ? 100m : 0m;
        var total = redeem ? 59m : 60m;
        var sale = c.Request with { CustomerId = customer.Id, LoyaltySnapshot = loyalty.Token, BenefitProof = proof,
            ExpectedPriceSegments = [new(0, 1, 60)], RedeemAmount = redeemAmount, ExpectedTotal = total };

        var wrongPrice = await c.Flush(sale with { ExpectedPriceSegments = [new(0, 1, 75)] });
        Assert.Equal(409, wrongPrice.ErrorStatusCode);
        Assert.Equal(50, c.Seed.Batch.Quantity);
        var created = await c.Flush(sale);
        Assert.Equal("created", created.Status);
        Assert.Equal(40m, created.Sale!.BenefitDiscountAmount);
        Assert.Equal(60m, Assert.Single(created.Sale.Items).Total);
        Assert.Equal(total, created.Sale.Subtotal);
        Assert.Null(created.Sale.LoyaltyAccrued);
        Assert.Equal(redeem ? redeemAmount : null, created.Sale.LoyaltyRedeemed);
        if (redeem)
            Assert.Equal(LoyaltyEntryType.Redemption, Assert.Single(c.Loyalty.LedgerEntries).EntryType);
        else
            Assert.Empty(c.Loyalty.LedgerEntries);
        var tx = Assert.Single(c.Seed.Pos.Transactions);
        Assert.Equal((customer.Id, c.Member.Id, benefit.Id), (tx.CustomerId, tx.LoyaltyMembershipId, tx.BenefitCodeId));
        Assert.Equal(total, customer.TotalSpent);
        Assert.Equal(40m, tx.BenefitDiscountAmount);
        var decision = System.Text.Json.JsonSerializer.Deserialize<PricingArchivedDecision>(tx.PricingSnapshot!.Payload,
            new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!;
        Assert.False(decision.FirstPurchaseEligible);
        Assert.False(decision.Benefit!.AllowBonusAccrual);
        Assert.Equal(40m, decision.Result.BenefitDiscountAmount);
        var replay = await c.Flush(sale);
        Assert.Equal("duplicate", replay.Status);
        Assert.Equal(created.Sale.Benefit, replay.Sale!.Benefit);
        Assert.Equal(created.Sale.BenefitDiscountAmount, replay.Sale.BenefitDiscountAmount);
        Assert.Equal(409, (await c.Flush(sale with { RedeemAmount = redeem ? 0 : 100 })).ErrorStatusCode);
        tx.CustomerId = null;
        tx.LoyaltyMembershipId = null;
        Assert.Equal("duplicate", (await c.Flush(sale)).Status);
        Assert.Equal(200m - redeemAmount, c.Member.Balance);
        Assert.Equal(redeem ? 1 : 0, c.Loyalty.LedgerEntries.Count);
    }

    [Fact]
    public async Task Benefit_can_disallow_redemption_even_when_its_price_loses_to_the_tier()
    {
        var c = new CertifiedLoyaltyContext();
        var at = c.Request.OccurredAt!.Value;
        var terms = new PosBenefitIdentity(Guid.NewGuid(), "0001", "Знижка") { DiscountPercent = 5, AllowBonusRedemption = false };
        var proof = ((IPosBenefitProofs)c.Proofs).Issue(new(c.Seed.Shift.TenantId, c.Seed.Shift.StoreId,
            c.Register, terms, at, null, at.AddMinutes(1)));

        var rejected = await c.Flush(c.Request with { BenefitProof = proof });
        Assert.Equal(400, rejected.ErrorStatusCode);
        Assert.Empty(c.Seed.Pos.Transactions);
        Assert.Empty(c.Loyalty.LedgerEntries);
        Assert.Equal(50, c.Seed.Batch.Quantity);
        Assert.Equal(200, c.Member.Balance);

        var accepted = await c.Flush(c.Request with { BenefitProof = proof, RedeemAmount = 0, ExpectedTotal = 75 });
        Assert.Equal("created", accepted.Status);
        Assert.Equal(0, accepted.Sale!.BenefitDiscountAmount);
        Assert.Equal(750, accepted.Sale.LoyaltyAccrued);
    }

    [Fact]
    public async Task Receipt_records_benefit_and_loyalty_together_and_replay_keeps_the_original_benefit()
    {
        var c = new CertifiedLoyaltyContext();
        var at = c.Request.OccurredAt!.Value;
        var tenant = c.Seed.Shift.TenantId;
        var customer = new Customer { TenantId = tenant, Name = "Benefit card holder" };
        c.Customers.Customers.Add(customer);
        c.Member.CustomerId = customer.Id;
        var loyalty = c.Proofs.Issue(tenant, c.Seed.Shift.StoreId, c.Register, c.Member.Id, customer.Id,
            PosLoyaltyTerms.From(c.Member, c.Settings, false), at, PosLoyaltyIdentification.MobileQr)!;
        var benefit = new PosBenefitIdentity(Guid.NewGuid(), "054455", "Пенсійна знижка");
        var proof = ((IPosBenefitProofs)c.Proofs).Issue(new(tenant, c.Seed.Shift.StoreId,
            c.Register, benefit, at, null, at.AddSeconds(1)));
        // The token has already expired in wall-clock time when the register flushes the original sale.
        var sale = c.Request with { BenefitProof = proof, CustomerId = customer.Id, LoyaltySnapshot = loyalty.Token };
        var result = await c.Flush(sale);
        Assert.Equal("created", result.Status);
        var receiptBenefit = new PosReceiptBenefit(benefit.Id, benefit.Code, benefit.Name);
        Assert.Equal(receiptBenefit, result.Sale!.Benefit);
        Assert.Equal(74m, result.Sale.Subtotal);
        Assert.Equal(740m, result.Sale.LoyaltyAccrued);
        var transaction = Assert.Single(c.Seed.Pos.Transactions);
        Assert.Equal(customer.Id, transaction.CustomerId);
        Assert.Equal(c.Member.Id, transaction.LoyaltyMembershipId);
        Assert.Equal(PosLoyaltyIdentification.MobileQr, transaction.LoyaltyIdentification);
        Assert.Equal(benefit.Id, transaction.BenefitCodeId);
        Assert.Equal(receiptBenefit, (await c.Flush(sale)).Sale!.Benefit);
        Assert.Equal(409, (await c.Flush(sale with { BenefitProof = null })).ErrorStatusCode);
        Assert.Single(c.Seed.Pos.Transactions);
    }

    [Theory]
    [InlineData("register")]
    [InlineData("store")]
    [InlineData("tenant")]
    [InlineData("expired")]
    public async Task Benefit_proof_must_be_valid_for_the_sale_scope_and_time(string invalid)
    {
        var c = new CertifiedLoyaltyContext();
        var at = c.Request.OccurredAt!.Value;
        var proof = ((IPosBenefitProofs)c.Proofs).Issue(new(
            invalid == "tenant" ? Guid.NewGuid() : c.Seed.Shift.TenantId,
            invalid == "store" ? Guid.NewGuid() : c.Seed.Shift.StoreId,
            invalid == "register" ? Guid.NewGuid() : c.Register,
            new(Guid.NewGuid(), "54455", "Пенсійна знижка"),
            at.AddMinutes(-1), null, invalid == "expired" ? at : at.AddMinutes(1)));

        var result = await c.Flush(c.Request with { BenefitProof = proof });
        Assert.Equal(409, result.ErrorStatusCode);
        Assert.Empty(c.Seed.Pos.Transactions);
        Assert.Equal(50, c.Seed.Batch.Quantity);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Physical_card_attaches_crm_customer_and_respects_revocation(bool linkIsCurrent)
    {
        var c = new CertifiedLoyaltyContext();
        var tenant = c.Seed.Shift.TenantId;
        var customer = new Customer { TenantId = tenant, Name = "Physical card holder" };
        c.Customers.Customers.Add(customer);
        c.PhysicalCards.VerifyAsync("pc1.synthetic", tenant, c.Seed.Shift.StoreId, c.Register, customer.Id,
            Arg.Any<DateTime>(), Arg.Any<CancellationToken>()).Returns(linkIsCurrent);
        var request = new CreateSaleRequest(c.Seed.Shift.Id, [new("CERTIFIED-LOYALTY", 1)], "Cash", 100,
            CustomerId: customer.Id, LoyaltyIdentificationProof: "pc1.synthetic");

        var (sale, error, status) = await c.Service.CreateSaleAsync(tenant, c.Cashier, request, registerId: c.Register);

        Assert.Empty(c.Loyalty.LedgerEntries);
        if (!linkIsCurrent)
        {
            Assert.Equal(409, status);
            Assert.NotNull(error);
            Assert.Empty(c.Seed.Pos.Transactions);
            return;
        }

        Assert.Null(error);
        Assert.Equal(100, sale!.Subtotal);
        var transaction = Assert.Single(c.Seed.Pos.Transactions);
        Assert.Equal(customer.Id, transaction.CustomerId);
        Assert.Null(transaction.LoyaltyMembershipId);
        Assert.Equal(PosLoyaltyIdentification.PhysicalCard, transaction.LoyaltyIdentification);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Online_sale_records_verified_method_using_live_prices(bool validProof)
    {
        var c = new CertifiedLoyaltyContext();
        c.Member.CurrentTier!.DiscountPercent = 10;
        var request = new CreateSaleRequest(c.Seed.Shift.Id, [new("CERTIFIED-LOYALTY", 1)], "Cash", 100,
            LoyaltyMembershipId: c.Member.Id,
            LoyaltyIdentificationProof: validProof ? c.Request.LoyaltySnapshot : "lo1.invalid");

        var (sale, error, _) = await c.Service.CreateSaleAsync(c.Seed.Shift.TenantId, c.Cashier, request, registerId: c.Register);

        Assert.Null(error);
        Assert.Equal(90, sale!.Subtotal);
        Assert.Equal(validProof ? PosLoyaltyIdentification.MobileQr : (PosLoyaltyIdentification?)null,
            Assert.Single(c.Seed.Pos.Transactions).LoyaltyIdentification);
    }

    [Fact]
    public async Task Original_tier_rates_conversion_caps_and_exclusions_survive_live_changes_and_replay_is_exact()
    {
        var c = new CertifiedLoyaltyContext();
        c.Member.CurrentTier!.DiscountPercent = 90; c.Member.CurrentTier.AccrualMultiplier = 90;
        c.Member.CurrentTierId = Guid.NewGuid(); c.Settings.BonusUnitsPerCurrencyUnit = 1;
        c.Settings.RedemptionCapPercent = 0; c.Settings.BonusExclusionsEnabled = true;
        c.Settings.ExcludedProductIdsJson = System.Text.Json.JsonSerializer.Serialize(new[] { c.Seed.Catalog.Products.Single().Id });
        var result = await c.Flush(); Assert.Equal("created", result.Status); Assert.Equal(74, result.Sale!.Subtotal);
        Assert.Equal(PosLoyaltyIdentification.MobileQr, c.Seed.Pos.Transactions.Single().LoyaltyIdentification);
        Assert.Equal(740, result.Sale.LoyaltyAccrued); Assert.Equal(840, c.Member.Balance);
        using var doc = System.Text.Json.JsonDocument.Parse(c.Seed.Pos.Transactions.Single().PricingSnapshot!.Payload);
        Assert.Equal("certified-sale-terms/live-balance", doc.RootElement.GetProperty("loyaltyContextOrigin").GetString());
        Assert.Equal(200, doc.RootElement.GetProperty("loyaltySource").GetProperty("balanceBefore").GetDecimal());
        Assert.DoesNotContain(c.Request.LoyaltySnapshot!, doc.RootElement.GetRawText());
        c.Member.Status = LoyaltyMembershipStatus.Blocked;
        Assert.Equal("duplicate", (await c.Flush()).Status); Assert.Equal(840, c.Member.Balance); Assert.Equal(49, c.Seed.Batch.Quantity);
        Assert.Equal(409, (await c.Flush(c.Request with { LoyaltySnapshot = null })).ErrorStatusCode);
    }

    [Theory]
    [InlineData("balance")][InlineData("blocked")][InlineData("program")][InlineData("module")][InlineData("proof")][InlineData("member")]
    public async Task Cached_terms_never_authorize_bad_identity_live_block_or_insufficient_balance(string reason)
    {
        var c = new CertifiedLoyaltyContext(); var r = c.Request;
        if (reason == "balance") c.Member.Balance = 99;
        if (reason == "blocked") c.Member.Status = LoyaltyMembershipStatus.Blocked;
        if (reason == "program") c.Settings.IsEnabled = false;
        if (reason == "module") c.Loyalty.ProgramAvailable = false;
        if (reason == "proof") r = r with { LoyaltySnapshot = "lo1.invalid" };
        if (reason == "member") r = r with { LoyaltyMembershipId = Guid.NewGuid() };
        var result = await c.Flush(r); Assert.Equal("failed", result.Status);
        Assert.Empty(c.Seed.Pos.Transactions); Assert.Empty(c.Loyalty.LedgerEntries); Assert.Equal(50, c.Seed.Batch.Quantity);
    }

    [Fact]
    public async Task Certified_first_reward_cannot_repeat_when_cashback_is_zero()
    {
        var c = new CertifiedLoyaltyContext(firstReward: true);
        Assert.Equal("created", (await c.Flush()).Status); Assert.Equal(205, c.Member.Balance);
        Assert.Equal("created", (await c.Flush(c.Request with { ClientTransactionId = Guid.NewGuid() })).Status);
        Assert.Equal(205, c.Member.Balance); Assert.Single(c.Loyalty.LedgerEntries);
    }
}

file sealed class ControlledOnlineBasePrices : IPosBasePriceResolver
{
    public bool Enabled { get; set; } = true;
    public string? Failure { get; set; }
    public int Calls { get; private set; }
    public decimal Price { get; set; } = 25;
    public bool IsEnabled(Guid tenant, Guid store) => Enabled;
    public Task<IReadOnlyDictionary<Guid, PosBasePriceDecision>> ResolveAsync(Guid tenant, Guid store, DateTime at,
        IReadOnlyList<PosBasePriceItem> items, CancellationToken ct = default)
    {
        Calls++; if (Failure != null) throw new PosPricingAuthorityException(Failure);
        return Task.FromResult<IReadOnlyDictionary<Guid, PosBasePriceDecision>>(items.ToDictionary(i => i.ItemId,
            i => new PosBasePriceDecision(i.ItemId, "planned-base.v1", "planned_price_list", Price, 7,
                Guid.NewGuid(), Guid.NewGuid(), 3, new string('a', 64), at, at.AddHours(1))));
    }
}

public sealed class PosOnlinePricingTests
{
    private static PosService Service(IPosRepository pos, IStockRepository stock, IItemRepository catalog, IPosBasePriceResolver prices, IPosPriceSnapshots? proofs = null, ILoyaltyRepository? loyalty = null)
    {
        var registers = Substitute.For<ICashRegisterRepository>();
        registers.HadSessionAtAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<DateTime>(), Arg.Any<TimeSpan>(), Arg.Any<CancellationToken>()).Returns(true);
        return new(pos, stock, catalog, new FakeDiscountRepo(), new FakeFiscalFactory(new NoopFiscalService()),
            loyalty ?? new FakeLoyaltyRepo(), new FakeCustomerRepo(), NullLogger<PosService>.Instance,
            registers: registers, priceSnapshots: proofs, basePrices: prices);
    }
    [Fact] public async Task Planned_base_and_VAT_are_archived_without_editing_catalog_and_replay_survives_rollback()
    {
        var s = SaleSeeder.Seed("P3-ONLINE"); var prices = new ControlledOnlineBasePrices(); var service = Service(s.Pos, s.Stock, s.Catalog, prices);
        var request = new CreateSaleRequest(s.Shift.Id, [new("P3-ONLINE", 2.5m)], "Cash", 500, ClientTransactionId: Guid.NewGuid());
        var r = await service.CreateSaleAsync(s.Shift.TenantId, Guid.NewGuid(), request);
        Assert.Null(r.Error); Assert.Equal(62.5m, r.Sale!.Subtotal); Assert.Equal(7.5m, s.Batch.Quantity);
        var tx = Assert.Single(s.Pos.Transactions); Assert.Equal(4.09m, tx.TaxAmount);
        var audit = System.Text.Json.JsonSerializer.Deserialize<PricingArchivedDecision>(tx.PricingSnapshot!.Payload,
            new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!;
        Assert.Equal(3, audit.Lines[0].BaseResolution!.Version); Assert.Equal(25, audit.Lines[0].Input.RetailPrice);
        Assert.Equal("matched", PricingShadow.Compare(new(s.Shift.TenantId, s.Shift.StoreId, new(audit.EvaluatedAt, TimeSpan.Zero),
            null, false, audit.Lines.Select(l => l.Input).ToArray(), [], null), audit.Result).Outcome);
        Assert.Equal(10, s.Catalog.Products.Single().PriceRetail); Assert.Equal(20, s.Catalog.Products.Single().VatRate);
        prices.Enabled = false; prices.Price = 99;
        var replay = await service.CreateSaleAsync(s.Shift.TenantId, Guid.NewGuid(), request);
        Assert.Null(replay.Error); Assert.Equal(tx.Id, replay.Sale!.TransactionId); Assert.Equal(1, prices.Calls);
        var legacy = await service.CreateSaleAsync(s.Shift.TenantId, Guid.NewGuid(), request with {
            ClientTransactionId = Guid.NewGuid(), Items = [new("P3-ONLINE", 1)] });
        Assert.Null(legacy.Error); Assert.Equal(10, legacy.Sale!.Subtotal); Assert.Equal(1, prices.Calls);
        Assert.DoesNotContain("baseResolution", s.Pos.Transactions.Last().PricingSnapshot!.Payload);
    }
    [Theory] [InlineData("pricing_inventory_not_ready")] [InlineData("pricing_missing_price")]
    [InlineData("pricing_source_incompatible")]
    public async Task Authority_error_cannot_fall_back_or_change_stock(string code)
    {
        var s = SaleSeeder.Seed("P3-ERROR"); var prices = new ControlledOnlineBasePrices { Failure = code };
        var r = await Service(s.Pos, s.Stock, s.Catalog, prices).CreateSaleAsync(s.Shift.TenantId, Guid.NewGuid(), new(s.Shift.Id, [new("P3-ERROR", 1)], "Cash", 500));
        Assert.Equal(409, r.StatusCode); Assert.Contains(code, r.Error!); Assert.Equal(10, s.Batch.Quantity);
        Assert.Empty(s.Pos.Transactions); Assert.Empty(s.Pos.Events); Assert.Equal(0, s.Pos.SaveCount);
    }
    [Fact] public async Task Changed_expected_total_is_rejected_before_stock_changes()
    {
        var s = SaleSeeder.Seed("P3-TOTAL"); var r = await Service(s.Pos, s.Stock, s.Catalog, new ControlledOnlineBasePrices())
            .CreateSaleAsync(s.Shift.TenantId, Guid.NewGuid(), new(s.Shift.Id, [new("P3-TOTAL", 1)], "Cash", 500, ExpectedTotal: 10));
        Assert.Equal(409, r.StatusCode); Assert.Equal(10, s.Batch.Quantity); Assert.Empty(s.Pos.Transactions);
    }
    [Fact] public async Task Existing_member_discount_uses_planned_base_and_its_VAT()
    {
        var s = SaleSeeder.Seed("P3-TIER"); var loyalty = new FakeLoyaltyRepo();
        var tier = new LoyaltyTierDefinition { TenantId = s.Shift.TenantId, Name = "P3 tier", DiscountPercent = 20 };
        var member = new LoyaltyMembership { TenantId = s.Shift.TenantId, Status = LoyaltyMembershipStatus.Active,
            CurrentTierId = tier.Id, CurrentTier = tier };
        loyalty.Memberships.Add(member); loyalty.Settings.Add(new() { TenantId = s.Shift.TenantId });
        var r = await Service(s.Pos, s.Stock, s.Catalog, new ControlledOnlineBasePrices(), loyalty: loyalty)
            .CreateSaleAsync(s.Shift.TenantId, Guid.NewGuid(), new(s.Shift.Id, [new("P3-TIER", 1)], "Cash", 500, LoyaltyMembershipId: member.Id));
        Assert.Null(r.Error); Assert.Equal(20, r.Sale!.Subtotal);
        var line = Assert.Single(s.Pos.Transactions.Single().Items);
        Assert.Equal(25, line.PriceRetail); Assert.Equal(5, line.DiscountAmount); Assert.Equal(7, line.VatRate);
    }
    [Fact] public async Task Paid_offline_p1_receipt_keeps_original_price_when_online_authority_is_enabled()
    {
        var register = Guid.NewGuid(); var s = SaleSeeder.Seed("P3-PAID", registerId: register);
        var item = s.Catalog.Products.Single(); var at = DateTime.UtcNow;
        var proofs = new ShelfGuard.Infrastructure.Services.PosPriceSnapshots(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?> { ["Jwt:Secret"] = "synthetic-p3-offline-proof-0123456789" }).Build());
        var proof = proofs.Issue(new(item.Id, item.Name, item.Barcodes, 10, 20, item.Unit, true, at,
            item.CategoryId, item.TenantId, item.PricePurchase), at.AddMinutes(-1));
        var prices = new ControlledOnlineBasePrices { Failure = "must_not_resolve_paid_receipts" };
        var request = new CreateSaleRequest(s.Shift.Id, [new("P3-PAID", 1, proof.Token)], "Cash", 10,
            ClientTransactionId: Guid.NewGuid(), OccurredAt: at, ExpectedTotal: 10);
        var r = await Service(s.Pos, s.Stock, s.Catalog, prices, proofs).CreateSalesBatchAsync(s.Shift.TenantId, Guid.NewGuid(), new([request]), registerId: register);
        var result = Assert.Single(r.Result!.Results); Assert.Equal("created", result.Status); Assert.Equal(10, result.Sale!.Subtotal);
        Assert.Equal(0, prices.Calls); Assert.DoesNotContain("baseResolution", s.Pos.Transactions.Single().PricingSnapshot!.Payload);
    }
}
