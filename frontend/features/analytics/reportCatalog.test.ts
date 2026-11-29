import { describe, expect, it } from "vitest";
import { ANALYTICS_REPORTS, normalizeLegacyAnalyticsTabs, visibleAnalyticsReports } from "./reportCatalog";

const allReports = ANALYTICS_REPORTS.map((report) => report.id);

describe("analytics report navigation", () => {
  it("only shows server-authorized reports, even when all tabs are enabled", () => {
    expect(visibleAnalyticsReports(["Production"], ["analytics_reports"]).map((report) => report.href))
      .toEqual(["/analytics/production"]);
    expect(visibleAnalyticsReports([], ["analytics_reports"])).toEqual([]);
  });

  it("honors existing permission templates and preserves their report visibility when edited", () => {
    const legacy = ["production", "analytics", "/marketing-analytics/price-segments"];
    const normalized = [...normalizeLegacyAnalyticsTabs(legacy)];
    expect(normalized).toContain("production");
    expect(normalized).toContain("/analytics/marketing/price-segments");
    expect(visibleAnalyticsReports(allReports, normalized)).toEqual(visibleAnalyticsReports(allReports, legacy));
  });

  it("honors a fine-grained report tab", () => {
    expect(visibleAnalyticsReports(allReports, ["/analytics/register-stats"]).map((report) => report.id))
      .toEqual(["RegisterStats"]);
  });
});
