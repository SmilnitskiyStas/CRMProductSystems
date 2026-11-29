import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import en from "@/messages/en.json";
import { BenefitCodes } from "./BenefitCodes";

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), put: vi.fn() },
  ApiError: Error,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("edits a legacy code and saves the discount and loyalty permissions independently", async () => {
  const code = {
    id: "pension", code: "54455", name: "Pension discount", enabled: true,
    startsAt: null, endsAt: null, storeIds: ["shop"],
  };
  const configuration = {
    codes: [code], stores: [{ id: "shop", name: "Main store" }], canUseAllStores: false,
  };
  const labels = en.Dashboard.benefitCodes;
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  vi.mocked(api.get).mockResolvedValue(configuration);
  vi.mocked(api.put).mockResolvedValue(code);
  query.setQueryData(["pos-benefit-codes"], configuration);

  function button(text: string) {
    return Array.from(container.querySelectorAll("button")).find((node) => node.textContent === text)!;
  }

  function checkbox(text: string) {
    return Array.from(container.querySelectorAll("label"))
      .find((node) => node.textContent?.trim() === text)!.querySelector("input")!;
  }

  try {
    await act(async () => root.render(
      <QueryClientProvider client={query}>
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <BenefitCodes />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    ));
    await act(async () => button(labels.edit).click());
    const percent = container.querySelector<HTMLInputElement>("input[type=number]")!;
    expect(percent.value).toBe("0");
    expect(checkbox(labels.stackWithLoyaltyDiscount).checked).toBe(false);
    expect(checkbox(labels.allowBonusRedemption).checked).toBe(true);
    expect(checkbox(labels.allowBonusAccrual).checked).toBe(true);

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(percent, "12.25");
      percent.dispatchEvent(new Event("input", { bubbles: true }));
      checkbox(labels.stackWithLoyaltyDiscount).click();
      checkbox(labels.allowBonusAccrual).click();
    });
    await act(async () => {
      button(labels.save).click();
      await vi.waitFor(() => expect(api.put).toHaveBeenCalledWith("/api/pos-benefit-codes/pension", {
        code: "54455", name: "Pension discount", enabled: true, startsAt: null, endsAt: null, storeIds: ["shop"],
        discountPercent: 12.25, stackWithLoyaltyDiscount: true, allowBonusRedemption: true, allowBonusAccrual: false,
      }));
    });
  } finally {
    await act(async () => root.unmount());
    query.clear();
    container.remove();
  }
});
