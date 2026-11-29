using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ShelfGuard.Application.Features.CompetitorPrices;

namespace ShelfGuard.Infrastructure.Integrations.CompetitorPrices;

public sealed class RetailerPriceSource(
    HttpClient httpClient,
    IOptions<CompetitorPriceSourceOptions> options,
    TimeProvider timeProvider,
    ILogger<RetailerPriceSource> logger) : ICompetitorPriceSource
{
    private static readonly HashSet<string> AllowedHosts = new(StringComparer.OrdinalIgnoreCase)
    {
        "www.atbmarket.com",
        "atbmarket.com",
        "varus.ua",
        "www.varus.ua",
        "novus.zakaz.ua"
    };

    public async Task<IReadOnlyList<CompetitorPriceOffer>> GetOffersAsync(
        IReadOnlyList<string> barcodes, CancellationToken cancellationToken, CompetitorPriceFilter? filter = null)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var gtins = barcodes.Select(NormalizeGtin).OfType<string>().ToHashSet(StringComparer.Ordinal);
        var now = timeProvider.GetUtcNow();
        var promotions = options.Value.Promotions
            .Where(promo => IsPromotionValid(promo) && Matches(gtins, promo.Barcode) &&
                            MatchesFilter(filter, promo.Retailer, promo.City))
            .ToArray();
        var observations = options.Value.Observations
            .Where(offer => IsObservationValid(offer, now) && Matches(gtins, offer.Barcode) &&
                            MatchesFilter(filter, offer.Retailer, offer.City))
            .Where(offer => !promotions.Any(promo => IsExpiredPromoPrice(offer, promo, now)))
            .GroupBy(offer => RetailerKey(offer.Retailer), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(group => group.Key, group => ToOffer(group.MaxBy(offer => offer.CheckedAt)!),
                StringComparer.OrdinalIgnoreCase);
        var requests = options.Value.ProductPages
            .Where(page => page.Enabled && !string.IsNullOrWhiteSpace(page.Retailer) &&
                           MatchesFilter(filter, page.Retailer, page.City))
            .Select(page => (Retailer: page.Retailer.Trim(), Url: GetRetailerUrl(page.Url),
                Gtin: NormalizeGtin(page.Barcode)))
            .Where(page => page.Url is not null && page.Gtin is not null && gtins.Contains(page.Gtin))
            .DistinctBy(page => RetailerKey(page.Retailer), StringComparer.OrdinalIgnoreCase)
            .Select(page => FetchOfferAsync(page.Retailer, page.Url!, page.Gtin!, cancellationToken));

        foreach (var liveOffer in await Task.WhenAll(requests))
        {
            var retailerKey = RetailerKey(liveOffer.Retailer);
            if (liveOffer.Status != "unavailable" || !observations.ContainsKey(retailerKey))
                observations[retailerKey] = liveOffer;
        }

        foreach (var retailerPromos in promotions.Where(promo => promo.EndsAt > now)
                     .GroupBy(promo => RetailerKey(promo.Retailer), StringComparer.OrdinalIgnoreCase))
        {
            var offer = observations.GetValueOrDefault(retailerPromos.Key)
                ?? new CompetitorPriceOffer(retailerPromos.First().Retailer.Trim(), null, "UAH", null, "unavailable", null);
            observations[retailerPromos.Key] = offer with
            {
                Promotions = retailerPromos.Select(promo => ToPromotion(promo, now))
                    .Distinct()
                    .OrderBy(promo => promo.State == "upcoming")
                    .ThenBy(promo => promo.StartsAt)
                    .ToArray()
            };
        }

        return observations.Values.OrderBy(offer => offer.Retailer, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    private async Task<CompetitorPriceOffer> FetchOfferAsync(
        string retailer, Uri url, string gtin, CancellationToken cancellationToken)
    {
        try
        {
            using var response = await httpClient.GetAsync(url, cancellationToken);
            if (response.IsSuccessStatusCode &&
                response.Content.Headers.ContentType?.MediaType is "text/html" or "application/xhtml+xml")
            {
                var html = await response.Content.ReadAsStringAsync(cancellationToken);
                var offer = RetailerStructuredOffer.Read(html, gtin);
                if (offer is not null)
                    return new(retailer, offer.Price, "UAH", url.AbsoluteUri, offer.Status, timeProvider.GetUtcNow());
            }
        }
        catch (HttpRequestException ex)
        {
            logger.LogDebug(ex, "Unable to read competitor price from {Retailer}", retailer);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogDebug("Competitor price request timed out for {Retailer}", retailer);
        }
        catch (RegexMatchTimeoutException)
        {
            logger.LogDebug("Competitor price parsing timed out for {Retailer}", retailer);
        }
        catch (InvalidOperationException ex) when (ex.InnerException is ArgumentException)
        {
            logger.LogDebug(ex, "Unable to decode competitor price response from {Retailer}", retailer);
        }

        return new(retailer, null, "UAH", url.AbsoluteUri, "unavailable", timeProvider.GetUtcNow());
    }

    internal static string? NormalizeGtin(string? barcode)
    {
        var trimmed = barcode?.Trim();
        if (trimmed is null || trimmed.Length is not (8 or 12 or 13 or 14) ||
            !trimmed.All(char.IsAsciiDigit))
        {
            return null;
        }

        var sum = 0;
        for (var i = trimmed.Length - 2; i >= 0; i--)
            sum += (trimmed[i] - '0') * ((trimmed.Length - 1 - i) % 2 == 1 ? 3 : 1);

        return (10 - sum % 10) % 10 == trimmed[^1] - '0' ? trimmed.PadLeft(14, '0') : null;
    }

    private static bool Matches(HashSet<string> gtins, string barcode) =>
        NormalizeGtin(barcode) is { } gtin && gtins.Contains(gtin);

    private static bool MatchesFilter(CompetitorPriceFilter? filter, string retailer, string? city) =>
        CitiesMatch(filter?.City, city) &&
        (filter is null || (CompetitorRetailers.ResolveId(retailer) is { } id && filter.RetailerIds.Contains(id)));

    private static string RetailerKey(string retailer) =>
        CompetitorRetailers.ResolveId(retailer) ?? retailer.Trim();

    private static bool CitiesMatch(string? first, string? second) =>
        string.Equals(CompetitorRetailers.NormalizeCity(first), CompetitorRetailers.NormalizeCity(second),
            StringComparison.OrdinalIgnoreCase);

    private static bool IsObservationValid(CompetitorPriceObservation offer, DateTimeOffset now) =>
        !string.IsNullOrWhiteSpace(offer.Retailer) && offer.CheckedAt != default && offer.CheckedAt <= now &&
        (offer.ValidUntil is null || offer.ValidUntil > now) &&
        string.Equals(offer.Currency, "UAH", StringComparison.OrdinalIgnoreCase) &&
        (offer.Status == "available" && offer.Price > 0 ||
         offer.Status == "outOfStock" && (offer.Price is null or > 0));

    private static CompetitorPriceOffer ToOffer(CompetitorPriceObservation offer) =>
        new(offer.Retailer.Trim(), offer.Price, "UAH", GetHttpsUrl(offer.Url)?.AbsoluteUri,
            offer.Status, offer.CheckedAt);

    private static bool IsPromotionValid(CompetitorPromotionObservation promo) =>
        !string.IsNullOrWhiteSpace(promo.Retailer) &&
        string.Equals(promo.Currency, "UAH", StringComparison.OrdinalIgnoreCase) &&
        promo.Price > 0 &&
        (promo.RegularPrice is null || promo.RegularPrice > promo.Price) &&
        promo.EndsAt != default &&
        (promo.StartsAt is null || promo.StartsAt < promo.EndsAt);

    private static bool IsExpiredPromoPrice(
        CompetitorPriceObservation offer, CompetitorPromotionObservation promo, DateTimeOffset now) =>
        promo.EndsAt <= now && offer.CheckedAt < promo.EndsAt &&
        (promo.StartsAt is null || offer.CheckedAt >= promo.StartsAt) &&
        offer.Price == promo.Price &&
        string.Equals(RetailerKey(offer.Retailer), RetailerKey(promo.Retailer), StringComparison.OrdinalIgnoreCase) &&
        CitiesMatch(offer.City, promo.City) &&
        NormalizeGtin(offer.Barcode) == NormalizeGtin(promo.Barcode);

    private static CompetitorPricePromotion ToPromotion(CompetitorPromotionObservation promo, DateTimeOffset now) =>
        new(promo.Price, promo.RegularPrice, promo.StartsAt, promo.EndsAt,
            promo.StartsAt > now ? "upcoming" : "active",
            string.IsNullOrWhiteSpace(promo.Title) ? null : promo.Title.Trim(),
            GetHttpsUrl(promo.Url)?.AbsoluteUri);

    private static Uri? GetRetailerUrl(string url) =>
        GetHttpsUrl(url) is { } uri && AllowedHosts.Contains(uri.IdnHost) ? uri : null;

    private static Uri? GetHttpsUrl(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps &&
        uri.IsDefaultPort && uri.HostNameType == UriHostNameType.Dns && uri.UserInfo.Length == 0
            ? uri
            : null;
}
