"use client";

import { RefreshCw, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { PageContainer } from "@/components/ui/PageContainer";
import { PageHeader } from "@/components/ui/PageHeader";
import { inputStyle } from "@/components/ui/fieldStyles";
import { useStores } from "@/features/stores/hooks/useStores";
import { useStoreContext, useStoreScopeReady } from "@/lib/useStoreContext";
import { useCompetitorPrices } from "../hooks/useCompetitorPrices";
import { CompetitorPreferencesPanel } from "./CompetitorPreferencesPanel";
import { CompetitorPricesTable } from "./CompetitorPricesTable";

const MAX_SELECTION = 1000;
const modeButtonStyle = "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
type Mode = "all" | "selected";

export function CompetitorPricesPage() {
  const t = useTranslations("Dashboard.competitorPrices");
  const [selected, setSelected] = useState(() => new Set<string>());
  const [mode, setMode] = useState<Mode>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectionLimitReached, setSelectionLimitReached] = useState(false);
  const locationId = useStoreContext((state) => state.selectedStoreIds.length === 1 ? state.selectedStoreIds[0] : null);
  const hasHydrated = useStoreContext((state) => state.hasHydrated);
  const storeScopeReady = useStoreScopeReady();
  const { data: stores, isPending: storesPending } = useStores();
  const scopeReady = storeScopeReady || (hasHydrated && !storesPending && !stores?.length);
  const [pagination, setPagination] = useState({ locationId, page: 1 });
  const page = pagination.locationId === locationId ? pagination.page : 1;

  function setPage(page: number) {
    setPagination({ locationId, page });
  }

  const searchTerm = search.trim();
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const hasNoSelection = mode === "selected" && selected.size === 0;
  const isDebouncing = searchTerm !== debouncedSearch;
  const query = useCompetitorPrices({
    page,
    search: debouncedSearch,
    itemIds: mode === "selected" ? [...selected].sort() : undefined,
    locationId,
    enabled: scopeReady && !hasNoSelection && !isDebouncing,
  });
  const result = !scopeReady || hasNoSelection || isDebouncing ? undefined : query.data;
  const isLoading = !scopeReady || (!hasNoSelection && (isDebouncing || query.isPending));
  const isError = scopeReady && !hasNoSelection && !isDebouncing && query.isError;
  const rows = result?.items ?? [];
  const visibleIds = rows.map((row) => row.itemId);

  function changeMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setPage(1);
    setSearch("");
    setDebouncedSearch("");
  }

  function changeSelection(ids: string[], checked: boolean) {
    const next = new Set(selected);
    for (const id of ids) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    if (next.size > MAX_SELECTION) {
      setSelectionLimitReached(true);
      return;
    }
    setSelectionLimitReached(false);
    setSelected(next);
    if (mode === "selected" && !visibleIds.some((id) => next.has(id))) setPage(1);
  }

  return (
    <PageContainer style={{ minWidth: 0 }}>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {scopeReady && <CompetitorPreferencesPanel key={locationId ?? "business"} locationId={locationId} />}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-muted/60 p-1">
          <button
            type="button"
            aria-pressed={mode === "all"}
            className={modeButtonStyle}
            onClick={() => changeMode("all")}
          >
            {t("allProducts")}
          </button>
          <button
            type="button"
            aria-pressed={mode === "selected"}
            className={modeButtonStyle}
            onClick={() => changeMode("selected")}
          >
            {t("selectedProducts", { count: selected.size })}
          </button>
        </div>
        <div className="relative w-full sm:w-72">
          <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            aria-label={t("search")}
            placeholder={t("search")}
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            style={{ ...inputStyle, paddingLeft: 34 }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {selected.size > 0 && (
            <Btn variant="ghost" onClick={() => { setSelected(new Set()); setSelectionLimitReached(false); if (mode === "selected") setPage(1); }}>
              {t("clearSelection")}
            </Btn>
          )}
          <Btn
            variant="ghost"
            icon={<RefreshCw size={15} aria-hidden="true" />}
            disabled={hasNoSelection || isLoading || query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t("refresh")}
          </Btn>
        </div>
      </div>
      {selectionLimitReached && <p role="alert" className="text-sm text-amber-300">{t("selectionLimit", { count: MAX_SELECTION })}</p>}
      {isError && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-300">{t("loadError")}</p>
          <Btn variant="ghost" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{t("retry")}</Btn>
        </div>
      )}
      <p className="text-sm text-muted-foreground">{t("comparisonBasis")}</p>
      <CompetitorPricesTable
        rows={rows}
        selected={selected}
        onSelect={changeSelection}
        page={result?.page ?? page}
        totalPages={result?.totalPages}
        totalCount={result?.totalCount}
        onPageChange={setPage}
        emptyMessage={
          isLoading ? <span role="status">{t("loading")}</span> :
          hasNoSelection ? t("noSelection") :
          isError ? undefined :
          t("noProducts")
        }
      />
    </PageContainer>
  );
}
