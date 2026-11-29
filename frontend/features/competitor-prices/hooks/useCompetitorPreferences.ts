import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCompetitorPreferences, updateCompetitorPreferences } from "../api/competitorPrices";

const PREFERENCES_KEY = ["competitor-preferences"] as const;

export function useCompetitorPreferences(locationId: string | null) {
  return useQuery({
    queryKey: [...PREFERENCES_KEY, locationId],
    queryFn: ({ signal }) => getCompetitorPreferences(locationId, signal),
    retry: false,
  });
}

export function useUpdateCompetitorPreferences() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: updateCompetitorPreferences,
    onSuccess: (preferences, { locationId }) => {
      client.setQueryData([...PREFERENCES_KEY, locationId], preferences);
      void client.invalidateQueries({ queryKey: PREFERENCES_KEY });
      void client.invalidateQueries({ queryKey: ["competitor-prices"] });
    },
  });
}
