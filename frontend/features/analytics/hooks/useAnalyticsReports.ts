"use client";

import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/features/auth/hooks/useAuth";
import { api } from "@/lib/api";
import { AppRoles } from "@/lib/roles";
import { visibleAnalyticsReports } from "../reportCatalog";

export const ANALYTICS_ACCESS_KEY = ["analytics-report-access"] as const;

export function useAnalyticsReports() {
  const me = useMe();
  const enabled = Boolean(me.data?.tenantId || me.data?.role === AppRoles.Provider);
  const query = useQuery({
    queryKey: ANALYTICS_ACCESS_KEY,
    queryFn: () => api.get<string[]>("/api/analytics/access"),
    enabled,
    staleTime: 0,
    refetchInterval: 30_000,
    retry: false,
  });

  return {
    reports: enabled && !query.isError ? visibleAnalyticsReports(query.data ?? [], me.data?.tabs) : [],
    pending: me.isLoading || (enabled && query.isPending),
    error: query.isError,
    canReadProductTrend: enabled && !query.isError && query.data?.includes("ProductTrend") === true,
  };
}
