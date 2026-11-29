"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Table, type TableColumn } from "@/components/ui/Table";
import { posAnalyticsApi, type PosDateRangeParams } from "../api/pos-analytics";
import type { PosLoyaltySalesRowDto } from "../types";

import { loyaltyIdentificationLabel } from "../loyaltyIdentification";

export function PosLoyaltySales({ filters }: { filters: PosDateRangeParams }) {
  const t = useTranslations("Dashboard.analytics.pos.loyaltySales");
  const locale = useLocale();
  const { data, isPending, isError } = useQuery({
    queryKey: ["pos-loyalty-sales", filters],
    queryFn: ({ signal }) => posAnalyticsApi.getLoyaltySales(filters, signal),
  });

  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "UAH" });
  const columns: TableColumn<PosLoyaltySalesRowDto>[] = [
    {
      key: "identification",
      header: t("identification"),
      render: (row) => t(loyaltyIdentificationLabel(row.identification, row.hasCustomerLink)),
    },
    { key: "receipts", header: t("receipts"), render: (row) => number.format(row.receiptCount) },
    { key: "sales", header: t("sales"), render: (row) => money.format(row.sales) },
    { key: "itemDiscounts", header: t("itemDiscounts"), render: (row) => money.format(row.itemDiscounts) },
    { key: "promotions", header: t("promotions"), render: (row) => money.format(row.promotionRuleDiscounts) },
    { key: "accrued", header: t("accrued"), render: (row) => number.format(row.pointsAccrued) },
    { key: "redeemed", header: t("redeemed"), render: (row) => number.format(row.pointsRedeemed) },
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-[15px] font-bold text-foreground">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("description")}</p>
      {isError ? (
        <p role="alert" className="text-sm text-red-400">{t("error")}</p>
      ) : (
        <Table
          columns={columns}
          rows={data ?? []}
          rowKey={(row) => `${row.identification}/${row.hasCustomerLink}`}
          emptyMessage={t("empty")}
          isLoading={isPending}
        />
      )}
    </section>
  );
}
