// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stockApi } from "@/features/shelf/api/stock";
import { locationsApi } from "../api/locations";
import { useZoneItemStatusCounts, useZoneStatusCounts } from "./useFloorPlan";
import type { ProductStockDto } from "@/features/shelf/types";

vi.mock("@/features/shelf/api/stock", () => ({ stockApi: { getAll: vi.fn() } }));
vi.mock("../api/locations", () => ({ locationsApi: { getZoneStockStatus: vi.fn() } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
let qc: QueryClient;
beforeEach(() => {
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); qc.clear(); vi.clearAllMocks(); });
async function render(node: React.ReactNode) {
  await act(async () => root.render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}
function Zones() { const q = useZoneStatusCounts("shop"); return <div>{q.data?.get("fridge")?.expired}</div>; }
function Items() { const q = useZoneItemStatusCounts("shop", "fridge"); return <div>{JSON.stringify(q.data?.get("milk"))}</div>; }

it("uses the full server summary instead of the first 200 batches", async () => {
  vi.mocked(locationsApi.getZoneStockStatus).mockResolvedValue([{ zoneId: "fridge", safe: 0, warning: 1, critical: 2, expired: 457, unplaced: 4 }]);
  await render(<Zones />);
  expect(host.textContent).toBe("457");
  expect(locationsApi.getZoneStockStatus).toHaveBeenCalledWith("shop");
  expect(stockApi.getAll).not.toHaveBeenCalled();
});
it("includes expired product batches from later pages of a large zone", async () => {
  const batch = { productId: "milk", storeId: "shop", zoneId: "fridge", quantity: 1, status: "safe", daysLeft: 15, expiryDate: "2026-12-01" } as ProductStockDto;
  vi.mocked(stockApi.getAll)
    .mockResolvedValueOnce({ items: Array.from({ length: 200 }, () => batch), page: 1, pageSize: 200, totalCount: 201 })
    .mockResolvedValueOnce({ items: [{ ...batch, quantity: 3, status: "expired", daysLeft: -1, expiryDate: "2026-11-18" }], page: 2, pageSize: 200, totalCount: 201 });
  await render(<Items />);
  expect(JSON.parse(host.textContent!)).toEqual({ counts: { safe: 200, warning: 0, critical: 0, expired: 1 }, totalQuantity: 203, nearestExpiryDays: -1, nearestExpiryDate: "2026-11-18" });
  expect(stockApi.getAll).toHaveBeenLastCalledWith({ store_id: "shop", zone_id: "fridge", page: 2, pageSize: 200 });
});
