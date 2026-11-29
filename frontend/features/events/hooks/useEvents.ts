import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { eventsApi } from "../api/events";
import { useStoreScopeReady } from "@/lib/useStoreContext";
import type { EventStorePrice, UpsertEventPayload } from "../types";

const EVENTS_KEY = ["demand-events"] as const;

export function useEvent(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...EVENTS_KEY, "detail", id],
    queryFn: () => eventsApi.getById(id),
    enabled,
  });
}

export function useEvents(from: string, to?: string, storeIds?: string[], enabled = true) {
  const ready = useStoreScopeReady();
  const query = useQuery({
    queryKey: [...EVENTS_KEY, from, to, storeIds],
    queryFn: () => eventsApi.getAll(from, to, storeIds),
    enabled: enabled && ready,
  });
  return { ...query, isLoading: !ready || query.isLoading };
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: EVENTS_KEY });
}

export function useCreateEvent() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (payload: UpsertEventPayload) => eventsApi.create(payload),
    onSuccess: invalidate,
  });
}

export function useUpdateEvent() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpsertEventPayload }) =>
      eventsApi.update(id, payload),
    onSuccess: invalidate,
  });
}

export function useSetStockEventPrice() {
  const invalidate = useInvalidate();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, stockId, storePrices }: { eventId: string; stockId: string; storePrices: EventStorePrice[] }) =>
      eventsApi.setStockPrice(eventId, stockId, storePrices),
    onSuccess: () => Promise.all([invalidate(), qc.invalidateQueries({ queryKey: ["stock"] })]),
  });
}

export function useDeleteEvent() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => eventsApi.delete(id),
    onSuccess: invalidate,
  });
}

export function useUpdateCoefficient() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ eventId, coefId, coefficient }: { eventId: string; coefId: string; coefficient: number }) =>
      eventsApi.updateCoefficient(eventId, coefId, coefficient),
    onSuccess: invalidate,
  });
}

export function useRemoveCoefficient() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ eventId, coefId }: { eventId: string; coefId: string }) =>
      eventsApi.removeCoefficient(eventId, coefId),
    onSuccess: invalidate,
  });
}

export function useSeedDefaults() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => eventsApi.seedDefaults(),
    onSuccess: invalidate,
  });
}
