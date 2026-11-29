// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FloorPlanPage from "@/app/(dashboard)/locations/[id]/floor-plan/page";
import en from "@/messages/en.json";

const state = vi.hoisted(() => ({ selectedStoreIds: ["shop-a"], ready: true, replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "shop-a" }), useRouter: () => ({ replace: state.replace, push: vi.fn() }) }));
vi.mock("@/lib/useStoreContext", () => ({
  useStoreContext: (select: (s: { selectedStoreIds: string[] }) => unknown) => select(state),
  useStoreScopeReady: () => state.ready,
}));
vi.mock("../hooks/useLocations", () => ({ useLocation: () => ({ data: { id: "shop-a", name: "Shop A", zones: [], floorPlan: null } }) }));
vi.mock("../hooks/useFloorPlan", () => ({
  parseFloorPlan: () => ({ zones: [], canvasW: 1400, canvasH: 900, grid: 20 }),
  useZoneStatusCounts: () => ({ data: new Map() }),
  useUpdateFloorPlan: () => ({}), useUploadFloorPlanBackground: () => ({}),
}));
vi.mock("./FloorPlanCanvas", () => ({ FloorPlanCanvas: () => <div>Plan canvas</div> }));
vi.mock("./FloorPlanSidePanel", () => ({ FloorPlanSidePanel: () => null }));
vi.mock("./ZoneDialog", () => ({ ZoneDialog: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  state.selectedStoreIds = ["shop-a"]; state.ready = true; state.replace.mockReset();
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render() { await act(async () => root.render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><FloorPlanPage /></NextIntlClientProvider>)); }

it("uses the header selection when changing to another store and has no internal store select", async () => {
  await render();
  expect(host.querySelector("select")).toBeNull();
  expect(state.replace).not.toHaveBeenCalled();
  state.selectedStoreIds = ["shop-b"];
  await render();
  expect(state.replace).toHaveBeenLastCalledWith("/locations/shop-b/floor-plan");
});
it("waits for the header store scope to hydrate before navigating", async () => {
  state.selectedStoreIds = ["shop-b"]; state.ready = false;
  await render();
  expect(state.replace).not.toHaveBeenCalled();
  state.ready = true;
  await render();
  expect(state.replace).toHaveBeenCalledWith("/locations/shop-b/floor-plan");
});
it("keeps the current plan for all stores or a multi-store selection that includes it", async () => {
  state.selectedStoreIds = [];
  await render();
  state.selectedStoreIds = ["shop-b", "shop-a"];
  await render();
  expect(state.replace).not.toHaveBeenCalled();
});
