"use client";

import { useTranslations } from "next-intl";
import { PageContainer } from "@/components/ui/PageContainer";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatsTab } from "@/features/registers/components/StatsTab";
import { usePrimaryStoreId, useStoreScopeReady } from "@/lib/useStoreContext";

export default function RegisterStatisticsPage() {
  const t = useTranslations("Dashboard.analyticsHub");
  const storeId = usePrimaryStoreId();
  const ready = useStoreScopeReady();

  return (
    <PageContainer>
      <PageHeader title={t("reports.RegisterStats")} />
      <div className="mt-4">
        {ready ? <StatsTab storeId={storeId} /> : <p role="status">{t("loading")}</p>}
      </div>
    </PageContainer>
  );
}
