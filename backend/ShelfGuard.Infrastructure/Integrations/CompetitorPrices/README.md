# Competitor price sources

`CompetitorPrices:Observations` accepts operator-provided observations from documented, authorized
sources. Set the time the price was actually checked, including its time zone. For each retailer
and matched barcode, the latest observation is used. A successful automatic check takes precedence.
If the automatic check fails, the previous verified observation keeps its original timestamp.

```json
{
  "CompetitorPrices": {
    "Observations": [],
    "Promotions": [],
    "ProductPages": [
      {
        "Barcode": "5449000028921",
        "Retailer": "АТБ",
        "Url": "https://www.atbmarket.com/product/napij-125-l-coca-cola-silnogazovanij-pet",
        "Enabled": false
      },
      {
        "Barcode": "5449000028921",
        "Retailer": "VARUS",
        "Url": "https://varus.ua/napiy-coca-cola-silnogazovaniy-1-5-l",
        "Enabled": false
      },
      {
        "Barcode": "5449000028921",
        "Retailer": "NOVUS",
        "Url": "https://novus.zakaz.ua/uk/products/napii-koka-kola-ukrayina--05449000028921/",
        "Enabled": false
      }
    ]
  }
}
```

An observation has `Barcode`, `Retailer`, `Price` (decimal), `Currency` (`UAH`), optional
`Url` (HTTPS), `Status` (`available` or `outOfStock`), and `CheckedAt` (ISO 8601). Omit the
price if an out-of-stock listing provides none. Keep channel, region and promotion conditions
consistent when collecting observations. Set `ValidUntil` to the exclusive expiry of a
time-limited price so the observation expires independently of the promotions configuration.

Add `City` to observations, promotions, or configured product pages when they are for a
specific city. For example, `"City": "Київ"` is eligible only for a profile with the same
city, ignoring case and extra whitespace. Records without a city appear when a profile
does not specify one. Use a city label consistently across records and profiles.

`CompetitorPrices:Promotions` accepts confirmed promotional offers. Each entry needs `Barcode`,
`Retailer`, `Price`, and `EndsAt` (exclusive). Optional fields are `Currency` (defaults to `UAH`),
`RegularPrice` (greater than the promotional price), `StartsAt`, `Title`, and a public HTTPS
`Url` for the promotion. Provide dates in ISO 8601 including a time zone. Supply `StartsAt` for
scheduled announcements. With no start date, a promotion is treated as active until it ends.

Promotion records describe advertised terms. The comparison uses a current available observation
or the live product page price. A future announcement alone supplies no comparison price, and
the promotion price never overwrites a current live offer. When a promotion ends, configured
observations of that promotional amount made during its window are excluded. Keep expired records
alongside their corresponding observations or give those observations a `ValidUntil` value. A
regular price listed on a campaign is displayed as campaign context.

`ProductPages` are examples of exact product mappings, disabled unless explicitly enabled.
Confirm each retailer allows automated extraction and the configured page publishes an
unambiguous schema.org product offer before enabling it. The connector checks the public
online offer in the source's default storefront context. Regional and in-store offers may differ.

Configure these values on the core API. Use its application settings locally or the API runtime
environment file for container deployments. ASP.NET Core environment keys use double underscores,
for example `CompetitorPrices__ProductPages__0__Barcode` and
`CompetitorPrices__Observations__0__CheckedAt`. Restart the core API to load updated values.
