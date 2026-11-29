// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import { StoreMap } from "./StoreMap";
import type { StoreZone } from "../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(zones: StoreZone[], isError = false, onRetry = vi.fn()) {
  await act(async () => root.render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><StoreMap zones={zones} isLoading={false} isError={isError} onRetry={onRetry} /></NextIntlClientProvider>));
}
const empty: StoreZone = { id: "empty", name: "Empty fridge", type: "fridge", status: "empty", safe: 0, warning: 0, critical: 0, expired: 0, locationId: "shop", locationName: "Shop" };
it("shows an empty created zone and links to its shelf builder", async () => {
  await render([empty, { ...empty, id: "checkout", name: "Checkout", type: "checkout" }]);
  expect(host.textContent).toContain("Empty fridge");
  expect(host.textContent).toContain("No stock");
  expect(host.textContent).toContain("Plan marker");
  expect(host.querySelector('a[href="/locations/shop/zones/empty/shelves"]')).not.toBeNull();
  expect(host.querySelector('a[href="/locations/shop/floor-plan"]')).not.toBeNull();
});
it("includes expired batches in the total and explains unplaced planogram stock", async () => {
  await render([{ ...empty, name: "Fridge", status: "expired", safe: 1, warning: 2, critical: 3, expired: 4, unplaced: 2 }]);
  expect(host.textContent).toContain("10 batches");
  expect(host.textContent).toContain("Includes 2 store batches");
  expect(host.querySelector('[title*="Expired: 4"]')).not.toBeNull();
});
it("labels unassigned stock and distinguishes stores with the same zone name", async () => {
  await render([empty, { ...empty, id: "b", locationId: "other", locationName: "Other shop" }, { ...empty, id: "none", isUnassigned: true, locationId: undefined }]);
  expect(host.textContent).toContain("Other shop");
  expect(host.textContent).toContain("No zone");
  expect(host.textContent).toContain("without a physical zone assignment");
});
it("offers a retry for loading failures instead of implying there are no zones", async () => {
  const retry = vi.fn();
  await render([], true, retry);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not load");
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(retry).toHaveBeenCalledOnce();
});
