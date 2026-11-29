import { useQuery } from "@tanstack/react-query";
import { getCompetitorPrices } from "../api/competitorPrices";

type QueryOptions = {
  page: number;
  search: string;
  itemIds?: string[];
  locationId: string | null;
  enabled: boolean;
};

const PAGE_SIZE = 20;

export function useCompetitorPrices({ page, search, itemIds, locationId, enabled }: QueryOptions) {
  const request = { page, pageSize: PAGE_SIZE, search: search || undefined, itemIds, locationId: locationId ?? undefined };
  return useQuery({
    queryKey: ["competitor-prices", request],
    queryFn: ({ signal }) => getCompetitorPrices(request, signal),
    enabled,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}
