import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { locationsApi, type CreateZoneDto } from "../api/locations";
import { stockApi } from "@/features/shelf/api/stock";
import type {
  FloorPlanLayout,
  LocationZoneDto,
  ShelfPlanLayout,
  ZoneItemSummary,
  ZoneStatus,
  ZoneStatusCounts,
} from "../types";

export function parseFloorPlan(raw: string | null): FloorPlanLayout {
  const empty: FloorPlanLayout = { version: 1, grid: 20, canvasW: 1400, canvasH: 900, zones: [] };
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<FloorPlanLayout>;
    if (!Array.isArray(parsed.zones)) return empty;
    return {
      version: 1,
      grid: parsed.grid ?? 20,
      canvasW: parsed.canvasW ?? 1400,
      canvasH: parsed.canvasH ?? 900,
      zones: parsed.zones,
      background: parsed.background ?? null,
    };
  } catch {
    return empty;
  }
}

export function parseShelfPlan(raw: string | null): ShelfPlanLayout {
  const empty: ShelfPlanLayout = { version: 1, grid: 20, canvasW: 1000, canvasH: 600, items: [] };
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<ShelfPlanLayout>;
    if (!Array.isArray(parsed.items)) return empty;
    return {
      version: 1,
      grid: parsed.grid ?? 20,
      canvasW: parsed.canvasW ?? 1000,
      canvasH: parsed.canvasH ?? 600,
      items: parsed.items,
      equipment: parsed.equipment,
    };
  } catch {
    return empty;
  }
}

export function useUpdateFloorPlan(locationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (layout: FloorPlanLayout) =>
      locationsApi.updateFloorPlan(locationId, JSON.stringify(layout)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["locations"] }),
  });
}

export function useUploadFloorPlanBackground(locationId: string) {
  return useMutation({
    mutationFn: ({ file, fileName }: { file: Blob; fileName?: string }) =>
      locationsApi.uploadFloorPlanBackground(locationId, file, fileName),
  });
}

export function useCreateZone(locationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateZoneDto) => locationsApi.createZone(locationId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["locations"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "zones"] });
    },
  });
}

export function useUpdateZonePosition(locationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ zone, shelfLayout }: { zone: LocationZoneDto; shelfLayout: ShelfPlanLayout }) =>
      locationsApi.updateZone(locationId, zone.id, {
        name: zone.name,
        type: zone.type,
        shelvesCount: zone.shelvesCount,
        tempMin: zone.tempMin,
        tempMax: zone.tempMax,
        isActive: zone.isActive,
        position: JSON.stringify(shelfLayout),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["locations"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "zones"] });
    },
  });
}

// Server-side summary covers all batches, including locations with more than 200 rows.
export function useZoneStatusCounts(locationId: string | null) {
  return useQuery({
    queryKey: ["locations", locationId, "zone-status"],
    queryFn: async () => {
      const rows = await locationsApi.getZoneStockStatus(locationId!);
      return new Map<string, ZoneStatusCounts>(rows.map(({ zoneId, ...counts }) =>
        [zoneId, counts],
      ));
    },
    enabled: !!locationId,
  });
}

// Per-product stock summary (status-bucket batch counts + total quantity + nearest expiry)
// within a single zone of one location, for the shelf-builder canvas's per-box status dot and
// hover popover. Read every page: one zone can also contain more than 200 batches.
export function useZoneItemStatusCounts(locationId: string | null, zoneId: string | null) {
  return useQuery({
    queryKey: ["locations", locationId, "zone-item-status", zoneId],
    queryFn: async () => {
      let pageNumber = 1;
      const byProduct = new Map<string, ZoneItemSummary>();
      for (;;) {
        const page = await stockApi.getAll({ store_id: locationId!, zone_id: zoneId!, page: pageNumber, pageSize: 200 });
        for (const b of page.items) {
          if (b.storeId !== locationId || b.zoneId !== zoneId || b.quantity <= 0) continue;
          let summary = byProduct.get(b.productId);
          if (!summary) {
            summary = {
              counts: { safe: 0, warning: 0, critical: 0, expired: 0 },
              totalQuantity: 0,
              nearestExpiryDays: null,
              nearestExpiryDate: null,
            };
            byProduct.set(b.productId, summary);
          }
          if (b.status in summary.counts) summary.counts[b.status as ZoneStatus]++;
          summary.totalQuantity += b.quantity;
          if (summary.nearestExpiryDays === null || b.daysLeft < summary.nearestExpiryDays) {
            summary.nearestExpiryDays = b.daysLeft;
            summary.nearestExpiryDate = b.expiryDate;
          }
        }
        if (page.items.length === 0 || pageNumber * page.pageSize >= page.totalCount) break;
        pageNumber++;
      }
      return byProduct;
    },
    enabled: !!locationId && !!zoneId,
  });
}
