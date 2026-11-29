using System.Net;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ShelfGuard.Application.Features.CompetitorPrices;

namespace ShelfGuard.Infrastructure.Integrations.CompetitorPrices;

public static class CompetitorPriceIntegrationExtensions
{
    public static IServiceCollection AddCompetitorPriceSources(
        this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<CompetitorPriceSourceOptions>(configuration.GetSection("CompetitorPrices"));
        services.TryAddSingleton(TimeProvider.System);
        services.AddHttpClient<ICompetitorPriceSource, RetailerPriceSource>(client =>
        {
            client.Timeout = TimeSpan.FromSeconds(6);
            client.MaxResponseContentBufferSize = 4 * 1024 * 1024;
            client.DefaultRequestHeaders.UserAgent.ParseAdd("ShelfGuard/1.0");
        }).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            AutomaticDecompression = DecompressionMethods.All,
            MaxConnectionsPerServer = 4
        });

        return services;
    }
}
