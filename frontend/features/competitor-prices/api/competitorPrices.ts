import { api } from "@/lib/api";
import type { PagedResult } from "@/lib/api-types";
import type { CompetitorPreferenceSelection, CompetitorPreferences, CompetitorPriceComparison } from "../types";

type CatalogQuery = { page: number; pageSize: number; search?: string; itemIds?: string[]; locationId?: string };

export function getCompetitorPrices({ page, pageSize, search, itemIds, locationId }: CatalogQuery, signal: AbortSignal) {
  if (itemIds) {
    return api.post<PagedResult<CompetitorPriceComparison>>(
      "/api/competitor-prices/selection",
      { itemIds, page, pageSize, search, ...(locationId ? { locationId } : {}) },
      { signal },
    );
  }

  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (search) params.set("search", search);
  if (locationId) params.set("locationId", locationId);
  return api.get<PagedResult<CompetitorPriceComparison>>(`/api/competitor-prices?${params}`, { signal });
}

export function getCompetitorPreferences(locationId: string | null, signal: AbortSignal) {
  const params = locationId ? `?${new URLSearchParams({ locationId })}` : "";
  return api.get<CompetitorPreferences>(`/api/competitor-prices/preferences${params}`, { signal });
}

export function updateCompetitorPreferences(selection: CompetitorPreferenceSelection) {
  return api.put<CompetitorPreferences>("/api/competitor-prices/preferences", selection);
}
