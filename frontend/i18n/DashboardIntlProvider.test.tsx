import { renderToStaticMarkup } from "react-dom/server";
import { useTranslations } from "next-intl";
import { describe, expect, it } from "vitest";
import { ANALYTICS_DIRECTIONS, ANALYTICS_REPORTS } from "@/features/analytics/reportCatalog";
import { DashboardIntlProvider } from "./DashboardIntlProvider";

function AnalyticsLabels() {
  const t = useTranslations("Dashboard.analyticsHub");
  return (
    <div>
      {t("title")} {t("directionsTitle")}
      {ANALYTICS_DIRECTIONS.map((direction) => <span key={direction}>{t(`directions.${direction}`)}</span>)}
      {ANALYTICS_REPORTS.map(({ id }) => <span key={id}>{t(`reports.${id}`)}</span>)}
    </div>
  );
}

describe("dashboard analytics translations", () => {
  it.each([
    ["uk", "Напрями аналітики", "Статистика кас"],
    ["en", "Analytics areas", "Register stats"],
  ] as const)("provides the analytics labels in %s", (locale, directions, report) => {
    const html = renderToStaticMarkup(
      <DashboardIntlProvider defaultLocale={locale}><AnalyticsLabels /></DashboardIntlProvider>,
    );

    expect(html).toContain(directions);
    expect(html).toContain(report);
    expect(html).not.toContain("Dashboard.analyticsHub.");
  });
});
