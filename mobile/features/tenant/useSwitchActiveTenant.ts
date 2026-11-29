import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useActiveTenantStore } from './store';
import { clearTenantQueries } from './queryIsolation';
import { trackConsumerEvent } from '@/features/consumer-analytics/analytics';
import { useLoyaltyUiStore } from '@/features/loyalty/store';

export function useSwitchActiveTenant() {
  const queryClient = useQueryClient();
  const activeTenantId = useActiveTenantStore((state) => state.activeTenantId);
  const setActiveTenantId = useActiveTenantStore((state) => state.setActiveTenantId);

  return useCallback(
    async (tenantId: string | null) => {
      // Publish the user's choice before any async work. The compatibility bridge and
      // membership coordinator otherwise restore the previous wallet selection.
      useLoyaltyUiStore.getState().setSelectedTenantId(tenantId);
      if (tenantId === activeTenantId) return;
      if (activeTenantId) await clearTenantQueries(queryClient, activeTenantId);
      await setActiveTenantId(tenantId);
      if (tenantId) void trackConsumerEvent('tenant_selected', tenantId, { source: 'membership_switch' });
    },
    [activeTenantId, queryClient, setActiveTenantId]
  );
}
