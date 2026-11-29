"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { StatusPill } from "@/components/ui/StatusPill";
import { Table, type TableColumn } from "@/components/ui/Table";
import type { CompetitorPriceComparison, CompetitorPriceOffer } from "../types";
import { comparisonPriceFormat, CompetitorOffers, CompetitorPromotions } from "./CompetitorOfferDetails";

const resultColors = {
  cheaper: { bg: "#10291E", text: "#86EFAC" },
  higher: { bg: "#3F2026", text: "#FCA5A5" },
  same: { bg: "#253040", text: "#CBD5E1" },
};

const checkboxStyle = "accent-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type Props = {
  rows: CompetitorPriceComparison[];
  selected: ReadonlySet<string>;
  onSelect: (itemIds: string[], checked: boolean) => void;
  page: number;
  totalPages?: number;
  totalCount?: number;
  onPageChange: (page: number) => void;
  emptyMessage?: ReactNode;
};

export function CompetitorPricesTable({ rows, selected, onSelect, emptyMessage, ...pageProps }: Props) {
  const t = useTranslations("Dashboard.competitorPrices");
  const format = useFormatter();
  const rowIds = rows.map((row) => row.itemId);
  const selectedCount = rowIds.filter((id) => selected.has(id)).length;
  const columns: TableColumn<CompetitorPriceComparison>[] = [
    {
      key: "select",
      header: (
        <input
          type="checkbox"
          className={checkboxStyle}
          aria-label={t("selectPage")}
          checked={rowIds.length > 0 && selectedCount === rowIds.length}
          disabled={rowIds.length === 0}
          ref={(input) => { if (input) input.indeterminate = selectedCount > 0 && selectedCount < rowIds.length; }}
          onChange={(event) => onSelect(rowIds, event.target.checked)}
        />
      ),
      render: (row) => (
        <input
          type="checkbox"
          className={checkboxStyle}
          aria-label={t("selectProductRow", { name: row.itemName })}
          checked={selected.has(row.itemId)}
          onChange={(event) => onSelect([row.itemId], event.target.checked)}
        />
      ),
      width: 40,
      align: "center",
    },
    {
      key: "product",
      header: t("product"),
      align: "left",
      width: "20%",
      render: (row) => (
        <>
          <div className="break-words font-semibold">{row.itemName}</div>
          {row.barcodes.length > 0 && (
            <div className="mt-1 break-all text-xs text-muted-foreground">{t("barcode")} · {row.barcodes.join(", ")}</div>
          )}
        </>
      ),
    },
    {
      key: "own-price",
      header: `${t("ownPrice")}, ${t("currencyUnit")}`,
      width: "12%",
      render: (row) => row.ownPrice == null ? t("priceMissing") : (
        <span className="whitespace-nowrap font-semibold tabular-nums">
          {format.number(row.ownPrice, comparisonPriceFormat(row.currency))}
        </span>
      ),
    },
    {
      key: "offers",
      header: `${t("retailerOffers")}, ${t("currencyUnit")}`,
      align: "left",
      width: "26%",
      render: (row) => <CompetitorOffers row={row} />,
    },
    {
      key: "comparison",
      header: `${t("comparison")}, ${t("currencyUnit")}`,
      width: "19%",
      render: (row) => <ComparisonResult row={row} />,
    },
    {
      key: "promotions",
      header: `${t("promotions")}, ${t("currencyUnit")}`,
      align: "left",
      render: (row) => <CompetitorPromotions offers={row.offers} />,
    },
  ];

  return (
    <Table
      columns={columns}
      rows={rows}
      rowKey={(row) => row.itemId}
      isRowSelected={(row) => selected.has(row.itemId)}
      minWidth={850}
      density="compact"
      emptyMessage={emptyMessage}
      {...pageProps}
    />
  );
}

function ComparisonResult({ row }: { row: CompetitorPriceComparison }) {
  const t = useTranslations("Dashboard.competitorPrices");
  const format = useFormatter();
  const candidates = row.offers.filter((offer): offer is CompetitorPriceOffer & { price: number } =>
    offer.status === "available" && offer.currency === row.currency && offer.price != null && offer.price > 0);
  if (row.ownPrice == null || candidates.length === 0) {
    return <span className="text-muted-foreground">{t("noComparison")}</span>;
  }

  const best = candidates.reduce((cheapest, offer) => offer.price < cheapest.price ? offer : cheapest);
  const difference = Math.round(row.ownPrice * 100) - Math.round(best.price * 100);
  const result = difference < 0 ? "cheaper" : difference > 0 ? "higher" : "same";
  const label = result === "same" ? t("same") : t(result, {
    difference: format.number(Math.abs(difference) / 100, comparisonPriceFormat(row.currency)),
  });

  return (
    <div className="space-y-1">
      <StatusPill {...resultColors[result]}>{label}</StatusPill>
      <div className="text-xs text-muted-foreground">{best.retailer}</div>
    </div>
  );
}
