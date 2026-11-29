import { beforeEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { locationsApi } from "@/features/locations/api/locations";
import type { LocationDto, LocationZoneDto } from "@/features/locations/types";
import { dashboardApi } from "./dashboard";

vi.mock("@/lib/api", () => ({ api: { get: vi.fn() } }));
vi.mock("@/features/locations/api/locations", () => ({ locationsApi: { getAll: vi.fn(), getZoneStockStatus: vi.fn() } }));
const noZone = "00000000-0000-0000-0000-000000000000";
const zone = (id: string, type = "fridge", isActive = true) => ({ id, name: id, type, isActive }) as LocationZoneDto;
const location = (id: string, zones: LocationZoneDto[], isActive = true) => ({ id, name: `Store ${id}`, zones, isActive }) as LocationDto;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockResolvedValue([{ zoneId: noZone, name: "Без зони", type: "other", safe: 1, warning: 2381, critical: 1, expired: 1 }]);
  vi.mocked(locationsApi.getAll).mockResolvedValue([
    location("a", [zone("fridge-a"), zone("empty-a"), zone("checkout-a", "checkout"), zone("inactive-zone", "shelf", false)]),
    location("b", [zone("fridge-b")]),
    location("inactive", [zone("hidden")], false),
  ]);
  vi.mocked(locationsApi.getZoneStockStatus).mockImplementation(async (id) => id === "a"
    ? [{ zoneId: "fridge-a", safe: 0, warning: 2, critical: 0, expired: 0, unplaced: 2 }]
    : [{ zoneId: "fridge-b", safe: 0, warning: 0, critical: 1, expired: 2 }]);
});

it("shows every active created zone, including empty zones and plan markers", async () => {
  const result = await dashboardApi.getStoreZones(["a"]);
  expect(result.map((z) => z.id)).toEqual(["fridge-a", "empty-a", "checkout-a", noZone]);
  expect(result.find((z) => z.id === "empty-a")).toMatchObject({ status: "empty", safe: 0, warning: 0, critical: 0, expired: 0 });
  expect(result[0]).toMatchObject({ warning: 2, unplaced: 2, locationId: "a", locationName: "Store a" });
  expect(locationsApi.getZoneStockStatus).toHaveBeenCalledTimes(1);
  expect(locationsApi.getZoneStockStatus).toHaveBeenCalledWith("a");
});
it("keeps physical unassigned stock separate and includes its expired batches", async () => {
  const result = await dashboardApi.getStoreZones(["a"]);
  expect(result.find((z) => z.isUnassigned)).toMatchObject({ id: noZone, status: "expired", expired: 1 });
  expect(result[0].isUnassigned).toBeUndefined();
  expect(api.get).toHaveBeenCalledWith("/api/stock/zones-summary?storeIds=a");
});
it("respects a different store selection and expired status wins over critical", async () => {
  const result = await dashboardApi.getStoreZones(["b"]);
  expect(result.map((z) => z.id)).toEqual(["fridge-b", noZone]);
  expect(result[0]).toMatchObject({ status: "expired", expired: 2, critical: 1, locationId: "b" });
  expect(locationsApi.getZoneStockStatus).toHaveBeenCalledTimes(1);
  expect(locationsApi.getZoneStockStatus).toHaveBeenCalledWith("b");
});
it("includes all active stores when all stores are selected", async () => {
  const result = await dashboardApi.getStoreZones([]);
  expect(result.map((z) => z.id)).toEqual(["fridge-a", "empty-a", "checkout-a", "fridge-b", noZone]);
  expect(locationsApi.getZoneStockStatus).toHaveBeenCalledTimes(2);
});
it("does not invent an unassigned zone when there is no unassigned stock", async () => {
  vi.mocked(api.get).mockResolvedValue([]);
  const result = await dashboardApi.getStoreZones(["a"]);
  expect(result).toHaveLength(3);
  expect(result.some((z) => z.isUnassigned)).toBe(false);
});
