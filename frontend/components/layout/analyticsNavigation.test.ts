import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { visibleAnalyticsReports } from "@/features/analytics/reportCatalog";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";
import { buildAnalyticsNavGroup } from "./Sidebar";

describe("analytics sidebar", () => {
  it.each([{ locale: "en", messages: en }, { locale: "uk", messages: uk }])(
    "groups accessible reports under their translated directions in $locale",
    ({ locale, messages }) => {
      const t = createTranslator({ locale, messages, namespace: "Dashboard.analyticsHub" });
      const group = buildAnalyticsNavGroup(t, visibleAnalyticsReports(["RegisterStats", "Rfm", "PriceSegments"]));

      expect(group.items.map(({ href, section }) => [href, section?.key])).toEqual([
        ["/analytics/register-stats", "sales"],
        ["/analytics/marketing", "marketing"],
        ["/analytics/marketing/price-segments", "marketing"],
      ]);
      expect(group.items.every((item) => item.exact && !item.label.includes("Dashboard.analyticsHub"))).toBe(true);
      expect(group.items[0].section?.label).toBe(t("directions.sales"));
    },
  );
});
