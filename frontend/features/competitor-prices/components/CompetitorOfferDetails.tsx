"use client";

import { ExternalLink } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { StatusPill } from "@/components/ui/StatusPill";
import type { CompetitorPriceComparison, CompetitorPriceOffer } from "../types";

const timeZone = "Europe/Kyiv";

export function comparisonPriceFormat(currency: string) {
  return currency === "UAH"
    ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    : { style: "currency" as const, currency };
}

function SourceLink({ url, retailer }: { url: string | null; retailer: string }) {
  const t = useTranslations("Dashboard.competitorPrices");
  if (!url?.startsWith("https://")) return null;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex rounded-sm p-0.5 text-blue-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      aria-label={`${t("openSource")} · ${retailer}`}
    >
      <ExternalLink size={13} aria-hidden="true" />
    </a>
  );
}

export function CompetitorOffers({ row }: { row: CompetitorPriceComparison }) {
  const t = useTranslations("Dashboard.competitorPrices");
  const format = useFormatter();
  if (row.offers.length === 0) {
    return <span className="text-muted-foreground">{t(row.barcodes.length ? "noOffers" : "noBarcode")}</span>;
  }

  const checks = row.offers.filter((offer) => offer.checkedAt != null);

  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-x-2 gap-y-1 text-xs">
        {row.offers.map((offer) => (
          <li key={offer.retailer}>
            <div className="flex flex-wrap items-center gap-x-1.5">
              <span className="font-medium">{offer.retailer}</span>
              {offer.price != null && (
                <span className="whitespace-nowrap font-semibold tabular-nums">
                  {format.number(offer.price, comparisonPriceFormat(offer.currency))}
                </span>
              )}
              <SourceLink url={offer.url} retailer={offer.retailer} />
            </div>
            {offer.status !== "available" && <span className="text-muted-foreground">{t(offer.status)}</span>}
          </li>
        ))}
      </ul>
      {checks.length > 0 && (
        <details className="mt-1 text-xs text-muted-foreground">
          <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            {t("checkedAt")}
          </summary>
          <ul className="mt-1 space-y-0.5">
            {checks.map(({ retailer, checkedAt }) => checkedAt && (
              <li key={retailer}>
                {retailer}{" · "}
                <time dateTime={checkedAt}>
                  {format.dateTime(new Date(checkedAt), { dateStyle: "short", timeStyle: "short", timeZone })}
                </time>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export function CompetitorPromotions({ offers }: { offers: CompetitorPriceOffer[] }) {
  const t = useTranslations("Dashboard.competitorPrices");
  const format = useFormatter();
  const promotions = offers.flatMap((offer) => (offer.promotions ?? []).map((promo) => ({ offer, promo })));
  if (promotions.length === 0) return <span className="text-muted-foreground">{t("noPromotions")}</span>;

  return (
    <ul className="divide-y divide-border">
      {promotions.map(({ offer, promo }, index) => (
        <li key={`${offer.retailer}-${index}`} className="space-y-0.5 py-1 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{offer.retailer}</span>
            {promo.state === "active" ? (
              <StatusPill bg="#442C16" text="#FCD34D">{t("activePromotion")}</StatusPill>
            ) : (
              <StatusPill bg="#18294A" text="#BFDBFE">{t("upcomingPromotion")}</StatusPill>
            )}
            <SourceLink url={promo.url} retailer={offer.retailer} />
          </div>
          {promo.title && <div className="text-xs">{promo.title}</div>}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 tabular-nums">
            <span className="whitespace-nowrap font-semibold">
              {format.number(promo.price, comparisonPriceFormat(offer.currency))}
            </span>
            {promo.regularPrice != null && (
              <span className="text-xs text-muted-foreground">
                {t("regularPrice")}{" "}
                {format.number(promo.regularPrice, comparisonPriceFormat(offer.currency))}
              </span>
            )}
          </div>
          {([["startsAt", promo.startsAt], ["endsAt", promo.endsAt]] as const).map(([label, date]) => date && (
            <div key={label} className="text-xs text-muted-foreground">
              {t(label)}{" "}<time dateTime={date}>{format.dateTime(new Date(date), { dateStyle: "short", timeZone })}</time>
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}
