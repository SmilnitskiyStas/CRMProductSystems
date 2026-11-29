"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { AccessDenied } from "@/components/AccessDenied";
import { PageContainer } from "@/components/ui/PageContainer";
import { useAnalyticsReports } from "@/features/analytics/hooks/useAnalyticsReports";

export default function AnalyticsReportLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const t = useTranslations("Dashboard.analyticsHub");
  const { reports, pending, error } = useAnalyticsReports();

  if (error) return <PageContainer><p role="alert">{t("loadError")}</p></PageContainer>;
  if (pending) return <PageContainer><p role="status">{t("loading")}</p></PageContainer>;
  if (!reports.some((report) => report.href === pathname)) return <AccessDenied title={t("title")} />;

  return children;
}
