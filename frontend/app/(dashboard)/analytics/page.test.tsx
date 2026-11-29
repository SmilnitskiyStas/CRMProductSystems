import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import AnalyticsIndexPage from "./page";

const { replace, useAnalyticsReports } = vi.hoisted(() => ({
  replace: vi.fn(),
  useAnalyticsReports: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/features/analytics/hooks/useAnalyticsReports", () => ({ useAnalyticsReports }));

it("redirects old analytics links to the first accessible report when several are available", async () => {
  const originalUrl = window.location.href;
  const root = createRoot(document.createElement("div"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    window.history.replaceState(null, "", "/analytics?from=2026-11-01#details");
    useAnalyticsReports.mockReturnValue({
      reports: [{ href: "/analytics/production" }, { href: "/analytics/marketing" }],
      pending: false,
      error: false,
    });

    await act(async () => root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <AnalyticsIndexPage />
      </NextIntlClientProvider>,
    ));

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/analytics/production?from=2026-11-01#details");
  } finally {
    await act(async () => root.unmount());
    window.history.replaceState(null, "", originalUrl);
    vi.unstubAllGlobals();
  }
});
