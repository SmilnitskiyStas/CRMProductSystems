"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Table, type TableColumn } from "@/components/ui/Table";
import { posAnalyticsApi, type PosDateRangeParams } from "../api/pos-analytics";
import type { PosCustomerCoverageRowDto } from "../types";

const pageSize = 20;

export function PosCustomerCoverage({ filters }: { filters: PosDateRangeParams }) {
  const t = useTranslations("Dashboard.analytics.pos.customerCoverage");
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const { data, isPending, isError } = useQuery({
    queryKey: ["pos-customer-coverage", filters],
    queryFn: ({ signal }) => posAnalyticsApi.getCustomerCoverage(filters, signal),
  });

  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const month = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const rows = data ?? [];
  const receipts = rows.reduce((sum, row) => sum + row.receiptCount, 0);
  const linked = rows.reduce((sum, row) => sum + row.customerReceiptCount, 0);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const activePage = Math.min(page, totalPages);
  const start = (activePage - 1) * pageSize;

  const columns: TableColumn<PosCustomerCoverageRowDto>[] = [
    { key: "month", header: t("month"), render: (row) => month.format(new Date(row.month)) },
    { key: "store", header: t("store"), render: (row) => row.storeName ?? t("unknownStore") },
    { key: "total", header: t("receipts"), render: (row) => number.format(row.receiptCount) },
    { key: "linked", header: t("linked"), render: (row) => number.format(row.customerReceiptCount) },
    { key: "membership", header: t("membershipOnly"), render: (row) => number.format(row.membershipOnlyReceiptCount) },
    { key: "share", header: t("share"), render: (row) => percent.format(row.customerReceiptCount / row.receiptCount) },
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-[15px] font-bold text-foreground">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("description")}</p>
      {receipts > 0 && (
        <p className="text-sm font-medium tabular-nums">
          {t("total", { linked: number.format(linked), receipts: number.format(receipts), share: percent.format(linked / receipts) })}
        </p>
      )}
      {isError ? (
        <p role="alert" className="text-sm text-red-400">{t("error")}</p>
      ) : (
        <Table
          columns={columns}
          rows={rows.slice(start, start + pageSize)}
          rowKey={(row) => `${row.month}/${row.storeId}`}
          emptyMessage={t("empty")}
          isLoading={isPending}
          page={activePage}
          totalPages={totalPages}
          totalCount={rows.length}
          onPageChange={setPage}
        />
      )}
    </section>
  );
}
