"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Btn } from "@/components/ui/Btn";
import { PageContainer } from "@/components/ui/PageContainer";
import { PageHeader } from "@/components/ui/PageHeader";
import { Table, type TableColumn } from "@/components/ui/Table";
import { filterInputStyle, labelStyle } from "@/components/ui/fieldStyles";
import { toDateInputValue } from "@/components/ui/DateRangePicker";
import { api } from "@/lib/api";
import { downloadFile } from "@/lib/download";
import { useStoreContext, useStoreScopeReady } from "@/lib/useStoreContext";

const resource = "/api/marketing-analytics/bonus-movement";
const entryTypes = ["accrual", "reward", "redemption", "expiry", "manual_adjustment"] as const;

interface BonusTotals {
  entryType: string;
  count: number;
  credited: number;
  debited: number;
  unassignedCount: number;
}

interface BonusOperation {
  id: string;
  occurredAt: string;
  entryType: string;
  amount: number;
  receiptNumber: string | null;
  storeName: string | null;
}

interface BonusReport {
  totals: BonusTotals[];
  rows: BonusOperation[];
  count: number;
  page: number;
  totalPages: number;
  includesUnassigned: boolean;
}

export default function BonusMovementPage() {
  const t = useTranslations("Dashboard.bonusMovement");
  const stores = useStoreContext((state) => state.selectedStoreIds);
  const ready = useStoreScopeReady();
  const [range, setRange] = useState(() => {
    const today = new Date();
    const start = new Date(today);
    start.setUTCDate(today.getUTCDate() - 89);
    return { from: toDateInputValue(start), to: toDateInputValue(today) };
  });
  const [entryType, setEntryType] = useState("");
  const days = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000;
  const valid = days >= 0 && days < 366;
  const params = new URLSearchParams(range);
  for (const storeId of stores) params.append("storeIds", storeId);
  if (entryType) params.set("entryType", entryType);
  const query = params.toString();

  return (
    <PageContainer>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-border bg-card p-4">
        <label>
          <span style={labelStyle}>{t("from")}</span>
          <input type="date" value={range.from} max={range.to} style={filterInputStyle}
            onChange={(event) => setRange({ ...range, from: event.target.value })} />
        </label>
        <label>
          <span style={labelStyle}>{t("to")}</span>
          <input type="date" value={range.to} min={range.from} style={filterInputStyle}
            onChange={(event) => setRange({ ...range, to: event.target.value })} />
        </label>
        <label>
          <span style={labelStyle}>{t("detailFilter")}</span>
          <select value={entryType} style={filterInputStyle} onChange={(event) => setEntryType(event.target.value)}>
            <option value="">{t("allTypes")}</option>
            {entryTypes.map((type) => <option key={type} value={type}>{t(`types.${type}`)}</option>)}
          </select>
        </label>
      </div>

      {!valid && <p role="alert" className="text-sm text-red-400">{t("invalidPeriod")}</p>}
      {valid && !ready && <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>}
      {valid && ready && <BonusReportContent key={query} query={query} />}
    </PageContainer>
  );
}

function BonusReportContent({ query }: { query: string }) {
  const t = useTranslations("Dashboard.bonusMovement");
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const result = useQuery({
    queryKey: ["bonus-movement", query, page],
    queryFn: ({ signal }) => api.get<BonusReport>(`${resource}?${query}&page=${page}`, { signal }),
  });
  const data = result.data;

  async function exportCsv() {
    setExporting(true);
    setExportFailed(false);
    try {
      const range = new URLSearchParams(query);
      await downloadFile(`${resource}/export?${query}`, `bonus-movement-${range.get("from")}-${range.get("to")}.csv`);
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  }

  if (result.isError) return <p role="alert" className="text-sm text-red-400">{t("loadFailed")}</p>;
  if (!data) return <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>;

  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Kyiv" });
  const operationLabel = (type: string) => t.has(`types.${type}`) ? t(`types.${type}`) : t("other");
  const credited = data.totals.reduce((sum, total) => sum + total.credited, 0);
  const debited = data.totals.reduce((sum, total) => sum + total.debited, 0);
  const unassigned = data.totals.reduce((sum, total) => sum + total.unassignedCount, 0);
  const metrics = [
    { label: t("credited"), value: credited, color: "text-emerald-400" },
    { label: t("debited"), value: debited, color: "text-amber-300" },
    { label: t("net"), value: credited - debited, color: "text-foreground" },
    { label: t("count"), value: data.totals.reduce((sum, total) => sum + total.count, 0), color: "text-foreground" },
  ];
  const totalsColumns: TableColumn<BonusTotals>[] = [
    { key: "type", header: t("operation"), render: (row) => operationLabel(row.entryType) },
    { key: "credit", header: t("credited"), render: (row) => number.format(row.credited) },
    { key: "debit", header: t("debited"), render: (row) => number.format(row.debited) },
    { key: "count", header: t("count"), render: (row) => number.format(row.count) },
  ];
  const operationColumns: TableColumn<BonusOperation>[] = [
    { key: "date", header: t("date"), render: (row) => time.format(new Date(row.occurredAt)) },
    { key: "type", header: t("operation"), render: (row) => operationLabel(row.entryType) },
    { key: "amount", header: t("amount"), render: (row) => number.format(row.amount) },
    { key: "store", header: t("store"), render: (row) => row.storeName ?? t("unassigned") },
    { key: "receipt", header: t("receipt"), render: (row) => row.receiptNumber ?? "—" },
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map(({ label, value, color }) => (
          <div key={label} className="rounded-lg border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className={`mt-2 text-2xl font-semibold tabular-nums ${color}`}>{number.format(value)}</p>
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {data.includesUnassigned ? t("unassignedCount", { count: unassigned }) : t("scopedNotice")}
      </p>
      <section>
        <h2 className="mb-3 text-base font-semibold">{t("byType")}</h2>
        <Table columns={totalsColumns} rows={data.totals} rowKey={(row) => row.entryType} emptyMessage={t("empty")} />
      </section>
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{t("detail")}</h2>
          <Btn variant="ghost" icon={<Download size={14} />} onClick={exportCsv}
            disabled={exporting || data.count === 0 || data.count > 50_000}>{t("exportCsv")}</Btn>
        </div>
        {data.count > 50_000 && <p className="mb-2 text-sm text-muted-foreground">{t("exportLimit")}</p>}
        {exportFailed && <p role="alert" className="mb-2 text-sm text-red-400">{t("exportFailed")}</p>}
        <Table columns={operationColumns} rows={data.rows} rowKey={(row) => row.id} emptyMessage={t("empty")}
          page={data.page} totalPages={data.totalPages} totalCount={data.count} onPageChange={setPage} />
      </section>
    </>
  );
}
