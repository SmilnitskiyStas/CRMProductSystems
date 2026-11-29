using System.Net;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using ShelfGuard.Application.Features.CompetitorPrices;
using ShelfGuard.Infrastructure.Integrations.CompetitorPrices;
using Xunit;

namespace ShelfGuard.Tests.CompetitorPrices;

public sealed class RetailerPriceSourceTests
{
    private const string CokeBarcode = "5449000028921";
    private const string AtbUrl = "https://www.atbmarket.com/product/example";
    private const string VarusUrl = "https://varus.ua/example";
    private static readonly DateTimeOffset CheckedAt = new(2026, 11, 18, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task GetOffersAsync_UsesLatestObservationForNormalizedBarcode()
    {
        var handler = new TestHandler(_ => throw new InvalidOperationException("Unexpected HTTP request"));
        using var client = new HttpClient(handler);
        var source = CreateSource(client, new()
        {
            Observations =
            [
                Observation(52.99m, CheckedAt.AddHours(-1)),
                Observation(51.90m, CheckedAt),
                Observation(1m, CheckedAt.AddDays(1)),
                new() { Barcode = "5449000109255", Retailer = "Other", Price = 20, CheckedAt = CheckedAt }
            ],
            ProductPages = [new() { Barcode = CokeBarcode, Retailer = "АТБ", Url = AtbUrl }]
        });

        var offer = Assert.Single(await source.GetOffersAsync(["05449000028921"], CancellationToken.None));

        Assert.Equal(51.90m, offer.Price);
        Assert.Equal(CheckedAt, offer.CheckedAt);
        Assert.Equal(0, handler.RequestCount);
    }

    [Fact]
    public async Task GetOffersAsync_UsesMatchingStructuredOfferAndIsolatesUpstreamFailure()
    {
        var handler = new TestHandler(request => request.RequestUri?.Host == "www.atbmarket.com"
            ? new(HttpStatusCode.TooManyRequests)
            : Html("""
                <script type="application/ld+json">
                {"@graph":[
                  {"@type":"Product","gtin13":"5449000109255","offers":{
                    "@type":"Offer","availability":"https://schema.org/InStock","price":55,"priceCurrency":"UAH"}},
                  {"@type":"Product","gtin13":"5449000028921","offers":{
                    "@type":"Offer","availability":"https://schema.org/InStock","price":"61.90","priceCurrency":"UAH"}}
                ]}
                </script>
                """));
        using var client = new HttpClient(handler);
        var source = CreateSource(client, new()
        {
            Observations = [Observation(51.90m, CheckedAt.AddHours(-1))],
            ProductPages = [Page("АТБ", AtbUrl), Page("VARUS", VarusUrl)]
        });

        var offers = await source.GetOffersAsync([CokeBarcode], CancellationToken.None);

        Assert.Equal(61.90m, Assert.Single(offers, offer => offer.Retailer == "VARUS").Price);
        var priorOffer = Assert.Single(offers, offer => offer.Retailer == "АТБ");
        Assert.Equal(51.90m, priorOffer.Price);
        Assert.Equal(CheckedAt.AddHours(-1), priorOffer.CheckedAt);
        Assert.Equal(2, handler.RequestCount);
    }

    [Theory]
    [InlineData("5449000109255", "https://schema.org/InStock", "unavailable")]
    [InlineData(CokeBarcode, "https://schema.org/InStoreOnly", "unavailable")]
    [InlineData(CokeBarcode, "https://schema.org/OutOfStock", "outOfStock")]
    public async Task GetOffersAsync_OnlyShowsPricesForTheMappedProduct(
        string upstreamBarcode, string availability, string expectedStatus)
    {
        var handler = new TestHandler(_ => Html($$"""
            <script type='application/ld+json'>
            {"@type":"Product","gtin13":"{{upstreamBarcode}}","offers":{
            "@type":"Offer","availability":"{{availability}}","price":61.90,"priceCurrency":"UAH"} }
            </script>
            """));
        using var client = new HttpClient(handler);
        var source = CreateSource(client, new()
        {
            ProductPages = [Page("VARUS", VarusUrl), Page("Disallowed", "https://varus.ua.example.com/product")]
        });

        var offer = Assert.Single(await source.GetOffersAsync([CokeBarcode, "5449000109255"], CancellationToken.None));

        Assert.Equal(expectedStatus, offer.Status);
        if (expectedStatus == "unavailable")
            Assert.Null(offer.Price);
        Assert.Equal(1, handler.RequestCount);
    }

    [Fact]
    public async Task GetOffersAsync_ReportsUnavailableWhenTheUpstreamCharsetIsInvalid()
    {
        var handler = new TestHandler(_ =>
        {
            var response = Html("<html></html>");
            response.Content.Headers.ContentType!.CharSet = "invalid-charset";
            return response;
        });
        using var client = new HttpClient(handler);
        var source = CreateSource(client, new() { ProductPages = [Page("VARUS", VarusUrl)] });

        var offer = Assert.Single(await source.GetOffersAsync([CokeBarcode], CancellationToken.None));

        Assert.Equal("unavailable", offer.Status);
        Assert.Null(offer.Price);
    }

    [Fact]
    public async Task GetOffersAsync_ShowsConfirmedActiveAndUpcomingPromotionsWithoutInventingCurrentPrices()
    {
        using var client = new HttpClient(new TestHandler(_ => throw new InvalidOperationException("Unexpected HTTP request")));
        var source = CreateSource(client, new()
        {
            Observations = [Observation(51.90m, CheckedAt)],
            Promotions =
            [
                Promotion("АТБ", 51.90m, CheckedAt.AddHours(-1), CheckedAt.AddHours(1)),
                Promotion("VARUS", 40m, CheckedAt.AddHours(1), CheckedAt.AddDays(1)),
                new()
                {
                    Retailer = "Other",
                    Barcode = "5449000109255",
                    Price = 42m,
                    EndsAt = CheckedAt.AddDays(1)
                }
            ]
        });

        var offers = await source.GetOffersAsync([CokeBarcode], CancellationToken.None);

        Assert.Equal(2, offers.Count);
        var current = Assert.Single(offers, offer => offer.Retailer == "АТБ");
        Assert.Equal(51.90m, current.Price);
        Assert.Equal("active", Assert.Single(current.Promotions!).State);
        var future = Assert.Single(offers, offer => offer.Retailer == "VARUS");
        Assert.Equal("unavailable", future.Status);
        Assert.Null(future.Price);
        Assert.Null(future.CheckedAt);
        var promo = Assert.Single(future.Promotions!);
        Assert.Equal("upcoming", promo.State);
        Assert.Equal(40m, promo.Price);
        Assert.Equal(CheckedAt.AddHours(1), promo.StartsAt);
    }

    [Fact]
    public async Task GetOffersAsync_ExcludesExpiredPromotionAndObservationsOfItsPrice()
    {
        using var client = new HttpClient(new TestHandler(_ => throw new InvalidOperationException("Unexpected HTTP request")));
        var source = CreateSource(client, new()
        {
            Observations = [Observation(51.90m, CheckedAt.AddMinutes(-30))],
            Promotions = [Promotion("АТБ", 51.90m, CheckedAt.AddHours(-1), CheckedAt)]
        });

        Assert.Empty(await source.GetOffersAsync([CokeBarcode], CancellationToken.None));
    }

    [Fact]
    public async Task GetOffersAsync_KeepsFreshPriceWhenAnAdvertisedPromotionDiffers()
    {
        var handler = new TestHandler(_ => Html("""
            <script type='application/ld+json'>
            {"@type":"Product","gtin13":"5449000028921","offers":{
            "@type":"Offer","availability":"https://schema.org/InStock","price":61.90,"priceCurrency":"UAH"}}
            </script>
            """));
        using var client = new HttpClient(handler);
        var source = CreateSource(client, new()
        {
            ProductPages = [Page("VARUS", VarusUrl)],
            Promotions = [Promotion("VARUS", 40m, CheckedAt.AddDays(-1), CheckedAt.AddDays(1))]
        });

        var offer = Assert.Single(await source.GetOffersAsync([CokeBarcode], CancellationToken.None));

        Assert.Equal("available", offer.Status);
        Assert.Equal(61.90m, offer.Price);
        Assert.Equal(40m, Assert.Single(offer.Promotions!).Price);
    }

    [Fact]
    public async Task GetOffersAsync_ExpiresTimeLimitedObservationWithoutAnAssociatedPromotion()
    {
        using var client = new HttpClient(new TestHandler(_ => throw new InvalidOperationException("Unexpected HTTP request")));
        var expired = Observation(51.90m, CheckedAt.AddHours(-1));
        expired.ValidUntil = CheckedAt;
        var source = CreateSource(client, new() { Observations = [expired] });

        Assert.Empty(await source.GetOffersAsync([CokeBarcode], CancellationToken.None));
    }

    [Fact]
    public async Task GetOffersAsync_FiltersCityAndRetailerBeforeRankingOffersAndPromotions()
    {
        var handler = new TestHandler(_ => throw new InvalidOperationException("Unexpected HTTP request"));
        using var client = new HttpClient(handler);
        var kyiv = Observation(62m, CheckedAt.AddHours(-1));
        kyiv.City = "Київ";
        kyiv.Retailer = "ATB";
        var lviv = Observation(25m, CheckedAt);
        lviv.City = "Львів";
        var selectedPromo = Promotion("АТБ", 61m, CheckedAt, CheckedAt.AddDays(1));
        selectedPromo.City = "Київ";
        var excludedPromo = Promotion("АТБ", 20m, CheckedAt, CheckedAt.AddDays(1));
        excludedPromo.City = "Львів";
        var page = Page("VARUS", VarusUrl);
        page.City = "Київ";
        var source = CreateSource(client, new()
        {
            Observations = [kyiv, lviv, Observation(31m, CheckedAt)],
            Promotions = [selectedPromo, excludedPromo],
            ProductPages = [page],
        });

        var filter = new CompetitorPriceFilter("  київ ", new HashSet<string> { "atb" });
        var offer = Assert.Single(await source.GetOffersAsync([CokeBarcode], CancellationToken.None, filter));
        var unscoped = Assert.Single(await source.GetOffersAsync([CokeBarcode], CancellationToken.None));

        Assert.Equal(62m, offer.Price);
        Assert.Equal(61m, Assert.Single(offer.Promotions!).Price);
        Assert.Equal(31m, unscoped.Price);
        Assert.Null(unscoped.Promotions);
        Assert.Equal(0, handler.RequestCount);
    }

    private static RetailerPriceSource CreateSource(HttpClient client, CompetitorPriceSourceOptions options) =>
        new(client, Options.Create(options), new TestClock(), NullLogger<RetailerPriceSource>.Instance);

    private static CompetitorProductPage Page(string retailer, string url) =>
        new() { Barcode = CokeBarcode, Retailer = retailer, Url = url, Enabled = true };

    private static CompetitorPriceObservation Observation(decimal price, DateTimeOffset checkedAt) =>
        new() { Barcode = CokeBarcode, Retailer = "АТБ", Price = price, CheckedAt = checkedAt };

    private static CompetitorPromotionObservation Promotion(
        string retailer, decimal price, DateTimeOffset startsAt, DateTimeOffset endsAt) =>
        new() { Barcode = CokeBarcode, Retailer = retailer, Price = price, StartsAt = startsAt, EndsAt = endsAt };

    private static HttpResponseMessage Html(string html) =>
        new(HttpStatusCode.OK) { Content = new StringContent(html, System.Text.Encoding.UTF8, "text/html") };

    private sealed class TestClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => CheckedAt;
    }

    private sealed class TestHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        private int _requestCount;
        public int RequestCount => _requestCount;

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref _requestCount);
            return Task.FromResult(respond(request));
        }
    }
}
