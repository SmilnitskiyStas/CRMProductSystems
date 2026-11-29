"use client";

import { useMemo, useState } from "react";

import { useTranslations } from "next-intl";
import { usePrimaryStoreId, useStoreScopeReady } from "@/lib/useStoreContext";
import {
  usePosSummary,
  usePosSummaryCompare,
  usePosRevenueTrend,
  usePosRevenueTrendCompare,
  usePosTopProducts,
  useWorstProducts,
  usePromoNoSales,
  usePosCashiers,
} from "@/features/analytics/hooks/usePosAnalytics";
import { PosCustomerCoverage } from "@/features/analytics/components/PosCustomerCoverage";
import { PosLoyaltySales } from "@/features/analytics/components/PosLoyaltySales";
import { PosSummaryCards } from "@/features/analytics/components/PosSummaryCards";
import { PosRevenueTrendChart } from "@/features/analytics/components/PosRevenueTrendChart";
import { PosTopProductsTable } from "@/features/analytics/components/PosTopProductsTable";
import { PromoNoSalesBanner } from "@/features/analytics/components/PromoNoSalesBanner";
import { WorstProductsTable } from "@/features/analytics/components/WorstProductsTable";
import { PosCashierStatsTable } from "@/features/analytics/components/PosCashierStatsTable";
import { PosStoreDetailPanel } from "@/features/analytics/components/PosStoreDetailPanel";
import { PosPaymentPieChart } from "@/features/analytics/components/PosPaymentPieChart";
import { PosDayDetailPanel } from "@/features/analytics/components/PosDayDetailPanel";
import { ProductTrendPanel } from "@/features/analytics/components/ProductTrendPanel";
import { DateRangePicker, toDateInputValue, parseDateInputValue, type SimpleDateRange } from "@/components/ui/DateRangePicker";

// ── helpers ──────────────────────────────────────────────────────────────────

function toDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function defaultFrom(): string {
  const d = new Date();
  d.setDate(d.getDate() - 30);
  return toDateStr(d);
}

function defaultTo(): string {
  return toDateStr(new Date());
}

// ── style tokens (match rest of analytics) ────────────────────────────────────

const labelStyle: React.CSSProperties = {
  color: "hsl(var(--muted-foreground))",
  fontSize: 12,
  marginBottom: 4,
  display: "block",
};

const toggleBtn = (active: boolean): React.CSSProperties => ({
  padding: "7px 16px",
  fontSize: 12,
  fontWeight: 500,
  borderRadius: 6,
  border: "1px solid #1F2937",
  cursor: "pointer",
  background: active ? "#1D3461" : "#0D1117",
  color: active ? "#93C5FD" : "var(--text-secondary)",
  transition: "background 0.1s, color 0.1s",
});

const sectionTitle: React.CSSProperties = {
  color: "#E8EDF5",
  fontSize: 15,
  fontWeight: 700,
  margin: 0,
  marginBottom: 12,
};

// ── page ─────────────────────────────────────────────────────────────────────

export default function PosAnalyticsPage() {
  const t = useTranslations("Dashboard.analytics.pos.page");
  const tCommon = useTranslations("Common");
  const primaryStoreId = usePrimaryStoreId();

  const [from, setFrom] = useState<string>(defaultFrom);
  const [to, setTo] = useState<string>(defaultTo);

  // The store comes only from the header's global store selector (no per-page dropdown): no
  // selection = all stores (store_id omitted).
  const effectiveStoreId = primaryStoreId || undefined;
  const [groupBy, setGroupBy] = useState<"day" | "week">("day");
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [compareRange, setCompareRange] = useState<SimpleDateRange | undefined>(undefined);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<{ id: string; name: string } | null>(null);

  const range: SimpleDateRange = useMemo(
    () => ({ from: parseDateInputValue(from), to: parseDateInputValue(to) }),
    [from, to],
  );

  const params = useMemo(
    () => ({ from, to, store_id: effectiveStoreId }),
    [from, to, effectiveStoreId],
  );

  const compareFrom = compareRange ? toDateInputValue(compareRange.from) : undefined;
  const compareTo = compareRange ? toDateInputValue(compareRange.to) : undefined;

  const ready = useStoreScopeReady();
  const enabled = ready;
  const compareActive = enabled && compareEnabled && !!compareRange;

  const { data: summary, isLoading: summaryLoading } = usePosSummary(
    { from, to, store_id: effectiveStoreId },
    enabled && !compareEnabled,
  );
  const { data: summaryCompare, isLoading: summaryCompareLoading } = usePosSummaryCompare(
    { from, to, store_id: effectiveStoreId, compareFrom, compareTo },
    compareActive,
  );
  const { data: trend, isLoading: trendLoading } = usePosRevenueTrend(
    { ...params, group_by: groupBy },
    enabled && !compareEnabled,
  );
  const { data: trendCompare, isLoading: trendCompareLoading } = usePosRevenueTrendCompare(
    { ...params, group_by: groupBy, compareFrom, compareTo },
    compareActive,
  );
  const { data: topProducts, isLoading: topLoading } = usePosTopProducts(
    { ...params, limit: "10" },
    enabled,
  );
  const { data: worstProducts, isLoading: worstLoading } = useWorstProducts(
    { ...params, limit: "10" },
    enabled,
  );
  const { data: promoNoSales } = usePromoNoSales({ store_id: effectiveStoreId }, enabled);
  const { data: cashiers, isLoading: cashiersLoading } = usePosCashiers(
    { from, to, store_id: effectiveStoreId },
    enabled,
  );

  // Unified view of summary/trend regardless of compare mode.
  const effectiveSummary = compareEnabled ? summaryCompare?.current : summary;
  const effectiveSummaryLoading = compareEnabled ? summaryCompareLoading : summaryLoading;
  const effectiveTrend = compareEnabled ? (trendCompare ? { points: trendCompare.current, groupBy: trendCompare.groupBy } : undefined) : trend;
  const effectiveTrendLoading = compareEnabled ? trendCompareLoading : trendLoading;

  function handleDayClick(date: string) {
    // Clicking the already-selected day again collapses the panel (same toggle-on-reselect
    // convention as marketing-analytics/page.tsx's handleSelectSegment).
    setSelectedDay((prev) => (prev === date ? null : date));
  }

  function handleProductClick(productId: string, productName: string) {
    // Same toggle-on-reselect convention as handleDayClick above.
    setSelectedProduct((prev) => (prev?.id === productId ? null : { id: productId, name: productName }));
  }


  return (
    <div style={{ padding: "28px 32px", display: "flex", flexDirection: "column", gap: 28, width: "100%" }}>
      {/* Header */}
      <div>
        <h1 style={{ color: "#E8EDF5", fontSize: 22, fontWeight: 700, margin: 0 }}>{t("title")}</h1>
        <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 13, marginTop: 6, marginBottom: 0 }}>
          {t("subtitle")}
        </p>
      </div>

      {/* Filters */}
      <div
        style={{
          background: "#0D1117",
          border: "1px solid #1F2937",
          borderRadius: 10,
          padding: "16px 20px",
          display: "flex",
          flexWrap: "wrap",
          gap: 16,
          alignItems: "flex-end",
        }}
      >
        <DateRangePicker
          range={range}
          onRangeChange={(r) => { setFrom(toDateInputValue(r.from)); setTo(toDateInputValue(r.to)); }}
          compareEnabled={compareEnabled}
          onCompareToggle={setCompareEnabled}
          compareRange={compareRange}
          onCompareRangeChange={setCompareRange}
        />
        <div>
          <label style={labelStyle}>{t("trendLabel")}</label>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              style={toggleBtn(groupBy === "day")}
              onClick={() => setGroupBy("day")}
            >
              {t("trendDay")}
            </button>
            <button
              style={toggleBtn(groupBy === "week")}
              onClick={() => setGroupBy("week")}
            >
              {t("trendWeek")}
            </button>
          </div>
        </div>
      </div>

      {/* KPI summary cards */}
      {/* Promo items in stock that do not sell - probably not on the shelf; renders nothing when empty. */}
      {promoNoSales && <PromoNoSalesBanner data={promoNoSales} />}

      <section>
        <h2 style={sectionTitle}>{t("summarySection")}</h2>
        {effectiveSummaryLoading ? (
          <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{tCommon("loading")}</div>
        ) : effectiveSummary ? (
          <PosSummaryCards
            data={effectiveSummary}
            previous={compareEnabled ? summaryCompare?.comparison : undefined}
          />
        ) : (
          <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{t("noData")}</div>
        )}
      </section>

      {enabled && <PosCustomerCoverage key={`${from}/${to}/${effectiveStoreId ?? ""}`} filters={params} />}
      {enabled && <PosLoyaltySales filters={params} />}

      {/* Revenue trend */}
      <section>
        <h2 style={sectionTitle}>{t("revenueTrendSection")}</h2>
        {effectiveTrendLoading ? (
          <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{tCommon("loading")}</div>
        ) : effectiveTrend ? (
          <PosRevenueTrendChart
            data={effectiveTrend}
            from={from}
            comparison={
              compareEnabled && trendCompare
                ? { points: trendCompare.comparison, from: trendCompare.compareFrom }
                : undefined
            }
            onDayClick={handleDayClick}
            selectedDay={selectedDay}
          />
        ) : (
          <div
            style={{
              background: "#0D1117",
              border: "1px solid #1F2937",
              borderRadius: 10,
              padding: "20px 16px",
              color: "hsl(var(--muted-foreground))",
              fontSize: 13,
            }}
          >
            {t("noData")}
          </div>
        )}
      </section>

      {/* Day detail (from clicking a point on the revenue trend chart above) */}
      {selectedDay && (
        <PosDayDetailPanel
          date={selectedDay}
          storeId={effectiveStoreId}
          onClose={() => setSelectedDay(null)}
        />
      )}

      {/* Top products + Cashiers side by side */}
      <section>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div>
            {topLoading ? (
              <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{tCommon("loading")}</div>
            ) : topProducts ? (
              <PosTopProductsTable
                data={topProducts}
                onRowClick={handleProductClick}
                selectedProductId={selectedProduct?.id ?? null}
              />
            ) : null}
          </div>
          <div>
            {cashiersLoading ? (
              <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{tCommon("loading")}</div>
            ) : cashiers ? (
              <PosCashierStatsTable data={cashiers} />
            ) : null}
          </div>
        </div>
      </section>

      {/* Per-store + per-cashier detail — lazy: queried only after the user opens it */}
      <section>
        <PosStoreDetailPanel from={from} to={to} storeId={effectiveStoreId} />
      </section>

      {/* Worst-performing / dead-stock products — active, on-hand-stock items with no (or the
          least) sales in the period, so true zero-sale products surface as the actionable signal.
          Row click drives the exact same selectedProduct state as PosTopProductsTable above, so
          it opens the same ProductTrendPanel below — no separate panel/state. */}
      <section>
        {worstLoading ? (
          <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{tCommon("loading")}</div>
        ) : worstProducts ? (
          <WorstProductsTable
            data={worstProducts}
            onRowClick={handleProductClick}
            selectedProductId={selectedProduct?.id ?? null}
          />
        ) : null}
      </section>

      {/* Product trend (from clicking a row on the top products or worst products table above) */}
      {selectedProduct && (
        <ProductTrendPanel
          productId={selectedProduct.id}
          productName={selectedProduct.name}
          storeId={effectiveStoreId}
          onClose={() => setSelectedProduct(null)}
        />
      )}

      {/* Payment pie */}
      {effectiveSummary && effectiveSummary.totalRevenue > 0 && (
        <section>
          <h2 style={sectionTitle}>{t("paymentMethodsSection")}</h2>
          <div style={{ maxWidth: 400 }}>
            <PosPaymentPieChart data={effectiveSummary} />
          </div>
        </section>
      )}
    </div>
  );
}
