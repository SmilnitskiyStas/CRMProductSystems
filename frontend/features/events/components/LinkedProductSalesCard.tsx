"use client";

import { useMemo } from "react";
import { AreaChart, Area, Line, XAxis, Tooltip, ResponsiveContainer } from "recharts";
import { useLocale, useTranslations } from "next-intl";
import { TrendIndicator } from "@/components/ui/TrendIndicator";
import { useProductSalesTrendCompare } from "@/features/analytics/hooks/usePosAnalytics";
import type { DemandEvent } from "../types";
import { resolveEventWindowForYear } from "../utils";

interface Props {
  productId: string;
  productName: string;
  promoPrice?: number | null;
  future?: boolean;
  referenceDateIso: string;
  event: DemandEvent;
  storeId?: string;
}

const MS_PER_DAY = 86_400_000;

function daysBetween(fromStr: string, dateStr: string): number {
  return Math.round(
    (new Date(`${dateStr}T00:00:00Z`).getTime() - new Date(`${fromStr}T00:00:00Z`).getTime()) / MS_PER_DAY,
  );
}

/**
 * One compact card per event-linked product inside EventDetailPanel's performance
 * section — its own component instance (not inlined in a `.map()`) specifically so it can
 * call useProductSalesTrendCompare per-product without violating the rules of hooks.
 *
 * Window comes from resolveEventWindowForYear(event, referenceDateIso) — critical for a
 * recurring holiday, whose stored startsAt/endsAt carry a stale year. compareFrom/compareTo
 * are intentionally omitted from the query so the server applies its own auto-baseline (an
 * equal-length period immediately preceding from/to).
 */
export function LinkedProductSalesCard({ productId, productName, promoPrice, future, referenceDateIso, event, storeId }: Props) {
  const t = useTranslations("Dashboard.events.dayDetail");
  const locale = useLocale();
  const intlLocale = locale === "en" ? "en-US" : "uk-UA";

  const { from, to } = useMemo(
    () => resolveEventWindowForYear(event, referenceDateIso),
    [event, referenceDateIso],
  );

  const { data, isLoading, isError, canReadProductTrend } = useProductSalesTrendCompare(
    productId, { from, to, store_id: storeId }, !future,
  );

  const chartData = useMemo(() => {
    if (!data) return [];
    // Points are sparse (no entry for zero-activity days) and the two series don't share
    // array length/order — align by day offset from each series' own start date, same
    // technique as PosRevenueTrendChart.tsx's daysBetween/byOffset.
    const byOffset = new Map<number, { revenue?: number; comparisonRevenue?: number }>();
    for (const p of data.current) {
      const offset = daysBetween(data.from, p.date);
      byOffset.set(offset, { ...byOffset.get(offset), revenue: p.revenue });
    }
    for (const p of data.comparison) {
      const offset = daysBetween(data.compareFrom, p.date);
      byOffset.set(offset, { ...byOffset.get(offset), comparisonRevenue: p.revenue });
    }
    return Array.from(byOffset.entries())
      .sort(([a], [b]) => a - b)
      .map(([offset, v]) => ({ x: offset + 1, revenue: v.revenue, comparisonRevenue: v.comparisonRevenue }));
  }, [data]);

  if (!canReadProductTrend) return null;

  const hasAnySales = !future && !!data && (data.current.length > 0 || data.comparison.length > 0);
  const currency = new Intl.NumberFormat(intlLocale, { style: "currency", currency: "UAH", currencyDisplay: "narrowSymbol" });
  const quantity = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 3 });
  // SVG gradient ids must be unique per document — several cards can render at once.
  const gradientId = `eventProductRevenue-${productId}`;

  return (
    <div style={{ background: "#0D1117", border: "1px solid #1F2937", borderRadius: 8, padding: "10px 12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
        <span
          style={{
            color: "#E8EDF5",
            fontSize: 12,
            fontWeight: 600,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {productName}
        </span>
        {!future && data && (
          <TrendIndicator
            current={data.currentTotalRevenue}
            previous={data.comparisonTotalRevenue}
            format="currency"
            size="sm"
          />
        )}
      </div>

      {promoPrice != null && (
        <p className="mb-1 text-xs text-muted-foreground">
          {t("promoPriceLabel")} · <strong className="tabular-nums text-foreground">{currency.format(promoPrice)}</strong>
        </p>
      )}
      {!future && isLoading && <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, margin: 0 }}>{t("salesComparisonLoading")}</p>}
      {!future && isError && <p style={{ color: "#F87171", fontSize: 11, margin: 0 }}>{t("salesComparisonError")}</p>}
      {!future && !isLoading && !isError && data && !hasAnySales && (
        <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, margin: 0 }}>{t("salesComparisonNoSales")}</p>
      )}

      {data && hasAnySales && (
        <dl className="my-2 grid gap-2 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("performanceRevenue")}</dt>
            <dd>{t("performanceValues", {
              current: currency.format(data.currentTotalRevenue),
              previous: currency.format(data.comparisonTotalRevenue),
            })}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("performanceQuantity")}</dt>
            <dd>{t("performanceValues", {
              current: quantity.format(data.currentTotalQuantity),
              previous: quantity.format(data.comparisonTotalQuantity),
            })}</dd>
          </div>
          <div className="text-muted-foreground sm:col-span-2">
            <dt className="sr-only">{t("datesLabel")}</dt>
            <dd>{t("performancePeriods", {
              from: data.from,
              to: data.to,
              compareFrom: data.compareFrom,
              compareTo: data.compareTo,
            })}</dd>
          </div>
        </dl>
      )}

      {!isLoading && !isError && data && hasAnySales && (
        <ResponsiveContainer width="100%" height={90}>
          <AreaChart data={chartData} margin={{ left: 0, right: 4, top: 4, bottom: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <XAxis dataKey="x" hide />
            <Tooltip
              contentStyle={{
                background: "#111827",
                border: "1px solid #1F2937",
                borderRadius: 8,
                color: "#E8EDF5",
                fontSize: 11,
              }}
              formatter={(val, name) => {
                const v = Number(val);
                const label = name === "comparisonRevenue" ? t("comparisonSeriesLabel") : t("currentSeriesLabel");
                return [`${v.toLocaleString(intlLocale)} ₴`, label];
              }}
            />
            <Area
              type="monotone"
              dataKey="revenue"
              stroke="#3B82F6"
              strokeWidth={1.5}
              fill={`url(#${gradientId})`}
              dot={chartData.length === 1}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="comparisonRevenue"
              stroke="#A78BFA"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              dot={chartData.length === 1}
              connectNulls
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
