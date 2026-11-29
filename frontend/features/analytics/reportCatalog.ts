export const ANALYTICS_DIRECTIONS = ["inventory", "sales", "production", "mobile_app", "marketing"] as const;
export type AnalyticsDirection = (typeof ANALYTICS_DIRECTIONS)[number];

export const ANALYTICS_HOME = "/analytics";
export const ANALYTICS_TAB_GROUP = "analytics_reports";

export interface AnalyticsReportLink {
  id: string;
  direction: AnalyticsDirection;
  href: string;
  legacyTabs: readonly string[];
}

export const ANALYTICS_REPORTS = [
  { id: "Inventory", direction: "inventory", href: "/analytics/inventory", legacyTabs: ["analytics", "/analytics"] },
  { id: "Pos", direction: "sales", href: "/analytics/pos", legacyTabs: ["analytics"] },
  { id: "RegisterStats", direction: "sales", href: "/analytics/register-stats", legacyTabs: ["sales", "/registers"] },
  { id: "Production", direction: "production", href: "/analytics/production", legacyTabs: ["production", "/production/analytics"] },
  { id: "MobileApp", direction: "mobile_app", href: "/analytics/mobile-app", legacyTabs: ["analytics", "consumer_app", "/consumer-app/analytics"] },
  { id: "Rfm", direction: "marketing", href: "/analytics/marketing", legacyTabs: ["marketing_analytics", "/marketing-analytics"] },
  { id: "PriceSegments", direction: "marketing", href: "/analytics/marketing/price-segments", legacyTabs: ["marketing_analytics", "/marketing-analytics/price-segments"] },
  { id: "AudienceBuilder", direction: "marketing", href: "/analytics/marketing/audience-builder", legacyTabs: ["marketing_analytics", "/marketing-analytics/audience-builder"] },
  { id: "BonusMovement", direction: "marketing", href: "/analytics/marketing/bonus-movement", legacyTabs: ["marketing_analytics"] },
  { id: "PostCampaign", direction: "marketing", href: "/analytics/marketing/post-campaign", legacyTabs: ["marketing_analytics", "/marketing-analytics/post-campaign"] },
] as const satisfies readonly AnalyticsReportLink[];

export function visibleAnalyticsReports(allowed: readonly string[], tabs?: readonly string[] | null) {
  return ANALYTICS_REPORTS.filter((report) => allowed.includes(report.id) &&
    (!tabs?.length || tabs.includes(ANALYTICS_TAB_GROUP) || tabs.includes(report.href) ||
      report.legacyTabs.some((key) => tabs.includes(key))));
}

const operationalTabKeys = new Set(["sales", "/registers", "production", "consumer_app"]);

export function normalizeLegacyAnalyticsTabs(tabs: readonly string[]) {
  const normalized = new Set(tabs);
  for (const report of ANALYTICS_REPORTS) {
    for (const key of report.legacyTabs) {
      if (!operationalTabKeys.has(key) && tabs.includes(key)) {
        normalized.delete(key);
        normalized.add(report.href);
      }
    }
  }

  return normalized;
}
