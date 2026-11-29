import { api } from "@/lib/api";
import type {
  DemandEvent, EventCoefficient, EventStorePrice, UpsertEventPayload,
} from "../types";

export const eventsApi = {
  /** GET /api/events — events in [from, to], optionally filtered by store (repeated
   * ?storeIds=, omitted entirely when empty — same serialization style as usersApi.getAll). */
  getAll: (from: string, to?: string, storeIds?: string[]) => {
    const qs = new URLSearchParams({ from });
    if (to) qs.set("to", to);
    for (const id of storeIds ?? []) qs.append("storeIds", id);
    return api.get<DemandEvent[]>(`/api/events?${qs.toString()}`);
  },

  getById: (id: string) => api.get<DemandEvent>(`/api/events/${encodeURIComponent(id)}`),

  create: (payload: UpsertEventPayload) =>
    api.post<DemandEvent>("/api/events", payload),

  update: (id: string, payload: UpsertEventPayload) =>
    api.put<DemandEvent>(`/api/events/${id}`, payload),

  setStockPrice: (eventId: string, stockId: string, storePrices: EventStorePrice[]) =>
    api.put<DemandEvent>(`/api/events/${eventId}/stock-prices/${stockId}`, { storePrices }),

  delete: (id: string) => api.delete<void>(`/api/events/${id}`),

  updateCoefficient: (eventId: string, coefId: string, coefficient: number) =>
    api.put<EventCoefficient>(`/api/events/${eventId}/coefficients/${coefId}`, { coefficient }),

  removeCoefficient: (eventId: string, coefId: string) =>
    api.delete<void>(`/api/events/${eventId}/coefficients/${coefId}`),

  seedDefaults: () =>
    api.post<{ eventsCreated: number; coefficientsCreated: number }>("/api/events/seed-defaults"),
};
