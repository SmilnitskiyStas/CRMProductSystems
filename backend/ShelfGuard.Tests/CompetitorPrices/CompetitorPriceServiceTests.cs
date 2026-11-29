using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NSubstitute;
using ShelfGuard.Api.Controllers;
using ShelfGuard.Application.Features.CompetitorPrices;
using ShelfGuard.Application.Services;
using ShelfGuard.Domain.Constants;
using ShelfGuard.Domain.Entities;
using ShelfGuard.Domain.Interfaces;
using ShelfGuard.Infrastructure.Data;
using ShelfGuard.Infrastructure.Data.Repositories;
using Xunit;

namespace ShelfGuard.Tests.CompetitorPrices;

public sealed class CompetitorPriceServiceTests
{
    private readonly IItemRepository _items = Substitute.For<IItemRepository>();
    private readonly ICompetitorPriceSource _source = Substitute.For<ICompetitorPriceSource>();

    [Fact]
    public async Task GetAsync_ReturnsCatalogRetailPriceBesideMatchedOffers()
    {
        var item = new Item
        {
            TenantId = Guid.NewGuid(),
            Name = "Coca-Cola 1,25 л",
            Barcodes = ["5449000028921"],
            PriceRetail = 62.99m,
            PricePurchase = 45m,
        };
        var offer = new CompetitorPriceOffer("VARUS", 61.90m, "UAH", "https://varus.ua/", "available", null);
        using var cts = new CancellationTokenSource();
        _items.GetByIdAsync(item.Id, cts.Token).Returns(item);
        _source.GetOffersAsync(item.Barcodes, cts.Token).Returns(new[] { offer });

        var result = await new CompetitorPriceService(_items, _source).GetAsync(item.TenantId, item.Id, cts.Token);

        Assert.NotNull(result);
        Assert.Equal(item.Id, result.ItemId);
        Assert.Equal(item.Name, result.ItemName);
        Assert.Equal(item.Barcodes, result.Barcodes);
        Assert.Equal(62.99m, result.OwnPrice);
        Assert.Equal("UAH", result.Currency);
        Assert.Equal(offer, Assert.Single(result.Offers));
    }

    [Fact]
    public async Task GetAsync_WhenBarcodeAndOwnPriceAreMissing_ReturnsEmptyOffersAndNullPrice()
    {
        var item = new Item { TenantId = Guid.NewGuid(), Name = "Loose produce" };
        _items.GetByIdAsync(item.Id, CancellationToken.None).Returns(item);

        var result = await new CompetitorPriceService(_items, _source)
            .GetAsync(item.TenantId, item.Id, CancellationToken.None);

        Assert.NotNull(result);
        Assert.Null(result.OwnPrice);
        Assert.Empty(result.Offers);
        Assert.Empty(_source.ReceivedCalls());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Get_WhenItemIsUnknownOrFromAnotherTenant_ReturnsNotFound(bool otherTenant)
    {
        var tenant = Substitute.For<ITenantContext>();
        tenant.TenantId.Returns(Guid.NewGuid());
        var itemId = Guid.NewGuid();
        Item? item = otherTenant
            ? new Item { Id = itemId, TenantId = Guid.NewGuid(), Barcodes = ["5449000028921"] }
            : null;
        _items.GetByIdAsync(itemId, CancellationToken.None).Returns(item);
        var controller = CreateController(tenant);

        var result = await controller.Get(itemId, CancellationToken.None);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Empty(_source.ReceivedCalls());
    }

    [Fact]
    public async Task Get_WithoutTenantScope_ForbiddenBeforeLookup()
    {
        var tenant = Substitute.For<ITenantContext>();
        var controller = CreateController(tenant);

        var result = await controller.Get(Guid.NewGuid(), CancellationToken.None);

        Assert.IsType<ForbidResult>(result.Result);
        Assert.Empty(_items.ReceivedCalls());
        Assert.Empty(_source.ReceivedCalls());
    }

    [Fact]
    public async Task GetPageAsync_ReturnsOrderedCatalogRowsEvenWithoutOffers()
    {
        var tenantId = Guid.NewGuid();
        var withOffer = new Item
        {
            TenantId = tenantId, Name = "Coca-Cola 1,25 л", Barcodes = ["5449000028921"], PriceRetail = 62.99m,
        };
        var looseProduce = new Item { TenantId = tenantId, Name = "Loose produce", PriceRetail = 5m };
        var request = new CompetitorPricePageRequest { Page = 2, PageSize = 2 };
        var offer = new CompetitorPriceOffer("VARUS", 61.90m, "UAH", null, "available", null);
        _items.GetCompetitorPricePageAsync(tenantId, null, null, 2, 2, CancellationToken.None)
            .Returns((new List<Item> { withOffer, looseProduce }, 5));
        _source.GetOffersAsync(withOffer.Barcodes, Arg.Any<CancellationToken>()).Returns(new[] { offer });

        var result = await new CompetitorPriceService(_items, _source)
            .GetPageAsync(tenantId, request, null, CancellationToken.None);

        Assert.Equal(5, result.TotalCount);
        Assert.Equal(3, result.TotalPages);
        Assert.Equal(2, result.Page);
        Assert.Equal(2, result.PageSize);
        Assert.Equal(new[] { withOffer.Id, looseProduce.Id }, result.Items.Select(row => row.ItemId));
        Assert.Equal(offer, Assert.Single(result.Items[0].Offers));
        Assert.Empty(result.Items[1].Offers);
    }

    [Fact]
    public async Task GetSelection_EmptySelectionReturnsEmptyBeforeCatalogLookup()
    {
        var tenant = Substitute.For<ITenantContext>();
        tenant.TenantId.Returns(Guid.NewGuid());
        var controller = CreateController(tenant);

        var result = await controller.GetSelection(new CompetitorPriceSelectionRequest { ItemIds = [] }, CancellationToken.None);

        var response = Assert.IsType<OkObjectResult>(result.Result);
        var page = Assert.IsType<ShelfGuard.Application.Common.PagedResult<CompetitorPriceComparisonDto>>(response.Value);
        Assert.Empty(page.Items);
        Assert.Equal(0, page.TotalCount);
        Assert.Empty(_items.ReceivedCalls());
        Assert.Empty(_source.ReceivedCalls());
    }

    [Fact]
    public async Task GetPage_WithoutTenantScope_ForbiddenBeforeLookup()
    {
        var tenant = Substitute.For<ITenantContext>();
        var controller = CreateController(tenant);

        var result = await controller.GetPage(new CompetitorPricePageRequest(), CancellationToken.None);

        Assert.IsType<ForbidResult>(result.Result);
        Assert.Empty(_items.ReceivedCalls());
        Assert.Empty(_source.ReceivedCalls());
    }

    [Fact]
    public async Task CatalogQuery_FiltersTenantAndSelectionBeforePagingAndSortsEqualNamesById()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"competitor-page-{Guid.NewGuid()}")
            .Options;
        await using var db = new AppDbContext(options);
        var tenantId = Guid.NewGuid();
        var first = new Item { Id = Guid.Parse("00000000-0000-0000-0000-000000000001"), TenantId = tenantId, Name = "Soda" };
        var second = new Item { Id = Guid.Parse("00000000-0000-0000-0000-000000000002"), TenantId = tenantId, Name = "Soda" };
        var notSelected = new Item { TenantId = tenantId, Name = "A soda" };
        var otherTenant = new Item { TenantId = Guid.NewGuid(), Name = "A soda" };
        db.Items.AddRange(second, first, notSelected, otherTenant);
        await db.SaveChangesAsync();

        var repo = new ItemRepository(db);
        Guid[] ids = [second.Id, otherTenant.Id, first.Id];
        var (rows, total) = await repo.GetCompetitorPricePageAsync(tenantId, null, ids, 2, 1);
        var (allRows, allTotal) = await repo.GetCompetitorPricePageAsync(tenantId, null, null, 1, 20);
        var (outsideRows, outsideTotal) = await repo.GetCompetitorPricePageAsync(tenantId, null, ids, int.MaxValue, 50);

        Assert.Equal(2, total);
        Assert.Equal(second.Id, Assert.Single(rows).Id);
        Assert.Equal(3, allTotal);
        Assert.Equal(new[] { notSelected.Id, first.Id, second.Id }, allRows.Select(row => row.Id));
        Assert.Equal(2, outsideTotal);
        Assert.Empty(outsideRows);
    }

    [Fact]
    public void SelectionRequest_RejectsTooManyIdsAndInvalidPageSize()
    {
        var request = new CompetitorPriceSelectionRequest { ItemIds = new Guid[1001], PageSize = 51 };
        var errors = new List<ValidationResult>();

        Assert.False(Validator.TryValidateObject(request, new ValidationContext(request), errors, validateAllProperties: true));
        Assert.Contains(errors, error => error.MemberNames.Contains(nameof(request.ItemIds)));
        Assert.Contains(errors, error => error.MemberNames.Contains(nameof(request.PageSize)));
    }

    private CompetitorPricesController CreateController(ITenantContext tenant)
    {
        var workAccess = Substitute.For<IWorkAccessContext>();
        if (tenant.TenantId is Guid tenantId)
        {
            workAccess.GetAsync(CancellationToken.None).Returns(
                new WorkAccessScope(tenantId, Guid.NewGuid(), AppRoles.EnterpriseAdmin, true, [],
                    new HashSet<string>(), new Dictionary<string, bool>()));
        }

        var settings = new CompetitorPreferenceService(Substitute.For<ICompetitorPreferenceRepository>(),
            Substitute.For<ILocationRepository>(), workAccess);
        return new(new CompetitorPriceService(_items, _source), tenant, settings);
    }
}
