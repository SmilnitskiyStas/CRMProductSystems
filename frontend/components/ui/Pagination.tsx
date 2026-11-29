"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { Btn } from "./Btn";
import { filterInputStyle } from "./fieldStyles";

/**
 * Generic prev/next + "page X / Y" + total-count-label pagination footer, in the existing
 * dark inline-style theme (no shadcn dependency). Extracted from
 * `features/marketing-analytics/price-segments/components/TableControls.tsx`'s
 * `TablePaginationFooter` (kept as-is, out of scope) so lists outside marketing-analytics
 * (receipts/transfers/write-offs/stock) can share the same visuals without duplicating the
 * price-segments-specific translation namespace. Uses generic `Common.prev`/`Common.next`/
 * `Common.pageOf`/`Common.totalLabel` keys instead.
 */
export function Pagination({
  page,
  totalPages,
  totalCount,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalCount: number;
  onPageChange: (p: number) => void;
}) {
  const t = useTranslations("Common");
  const totalLabel = t("totalLabel", { count: totalCount });
  const pageInputRef = useRef<HTMLInputElement>(null);

  function jumpToPage() {
    const input = pageInputRef.current;
    if (!input?.reportValidity()) return;
    const targetPage = input.valueAsNumber;
    input.value = "";
    if (targetPage !== page) onPageChange(targetPage);
  }

  if (totalPages <= 1) {
    return (
      <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 12, marginTop: 10, textAlign: "right" }}>
        {totalLabel}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginTop: 14 }}>
      <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 12 }}>{totalLabel}</span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          style={{
            background: "transparent",
            border: "1px solid #1F2937",
            borderRadius: 6,
            padding: "5px 12px",
            color: page <= 1 ? "#374151" : "#9CA3AF",
            fontSize: 12,
            cursor: page <= 1 ? "default" : "pointer",
          }}
        >
          {t("prev")}
        </button>
        <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>{t("pageOf", { page, totalPages })}</span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          style={{
            background: "transparent",
            border: "1px solid #1F2937",
            borderRadius: 6,
            padding: "5px 12px",
            color: page >= totalPages ? "#374151" : "#9CA3AF",
            fontSize: 12,
            cursor: page >= totalPages ? "default" : "pointer",
          }}
        >
          {t("next")}
        </button>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            key={page}
            ref={pageInputRef}
            type="number"
            inputMode="numeric"
            min={1}
            max={totalPages}
            step={1}
            required
            aria-label={t("pageNumber")}
            placeholder={String(page)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              jumpToPage();
            }}
            style={{ ...filterInputStyle, width: "calc(4ch + 18px)", fontSize: 12, padding: "5px 8px" }}
          />
          <Btn variant="ghost" size="sm" aria-label={t("goToPage")} onClick={jumpToPage}>
            {t("goToPageButton")}
          </Btn>
        </div>
      </div>
    </div>
  );
}
