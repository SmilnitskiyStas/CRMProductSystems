"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { AccessDenied } from "@/components/AccessDenied";
import { PageContainer } from "@/components/ui/PageContainer";
import { useAnalyticsReports } from "@/features/analytics/hooks/useAnalyticsReports";

export default function AnalyticsIndexPage() {
  const t = useTranslations("Dashboard.analyticsHub");
  const router = useRouter();
  const { reports, pending, error } = useAnalyticsReports();
  const destination = !pending && !error ? reports[0]?.href : undefined;

  useEffect(() => {
    if (destination) router.replace(destination + window.location.search + window.location.hash);
  }, [destination, router]);

  if (error) return <PageContainer><p role="alert">{t("loadError")}</p></PageContainer>;
  if (pending || destination) return <PageContainer><p role="status">{t("loading")}</p></PageContainer>;
  return <AccessDenied title={t("title")} />;
}
