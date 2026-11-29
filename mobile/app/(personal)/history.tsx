import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAutoSelectMembership, useAvailableNetworks, useLoyaltyHistory, useMemberships } from '@/features/loyalty/hooks/useLoyalty';
import { useLoyaltyUiStore } from '@/features/loyalty/store';
import { HistoryFiltersSheet, type HistoryFilters } from '@/features/loyalty/components/HistoryFiltersSheet';
import { PurchaseHistoryList } from '@/features/loyalty/components/PurchaseHistoryList';
import type { LoyaltyLedgerEntry } from '@/features/loyalty/types';

function formatMoney(n: number): string {
  return (n >= 0 ? '+' : '') + n.toFixed(2);
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const ENTRY_TYPE_LABELS: Record<string, string> = {
  accrual: 'Нарахування',
  redemption: 'Списання',
  manual_adjustment: 'Коригування',
  expiry: 'Згорання',
  reward: 'Винагорода',
};

export default function LoyaltyHistoryScreen() {
  const { data: memberships, isLoading: membershipsLoading } = useMemberships();
  const selectedTenantId = useAutoSelectMembership(memberships);
  const setSelectedTenantId = useLoyaltyUiStore((s) => s.setSelectedTenantId);
  const [pagination, setPagination] = useState({ tenantId: selectedTenantId, page: 1 });
  const page = pagination.tenantId === selectedTenantId ? pagination.page : 1;
  const setPage = (next: number) => setPagination({ tenantId: selectedTenantId, page: next });
  const [mode, setMode] = useState<'purchases' | 'bonuses'>('purchases');
  const [storeSelection, setStoreSelection] = useState<{ tenantId: string | null; storeId: string | null }>({ tenantId: null, storeId: null });
  const storeId = storeSelection.tenantId === selectedTenantId ? storeSelection.storeId : null;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const networks = useAvailableNetworks();
  const tenantName = memberships?.find((membership) => membership.tenantId === selectedTenantId)?.tenantName;
  const storeName = networks.data?.find((network) => network.tenantId === selectedTenantId)?.stores.find((store) => store.storeId === storeId)?.storeName;

  function applyFilters(filters: HistoryFilters) {
    setSelectedTenantId(filters.tenantId);
    setStoreSelection({ tenantId: filters.tenantId, storeId: filters.storeId });
    setMode(filters.mode);
    setPagination({ tenantId: filters.tenantId, page: 1 });
    setFiltersOpen(false);
  }

  const { data, isLoading, isFetching, isError, refetch } = useLoyaltyHistory(selectedTenantId, page, 50, mode === 'bonuses');

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <View className="flex-row items-center px-5 pt-4 pb-3 bg-white border-b border-gray-100">
        <Ionicons name="time-outline" size={24} color="#16a34a" />
        <Text className="ml-3 flex-1 text-xl font-bold text-gray-900">Історія покупок</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Налаштування історії покупок"
          disabled={!memberships?.length} accessibilityState={{ expanded: filtersOpen, disabled: !memberships?.length }}
          onPress={() => setFiltersOpen(true)} className="ml-2 h-11 w-11 items-center justify-center rounded-full bg-gray-100">
          <Ionicons name="options-outline" size={24} color="#15803d" />
        </Pressable>
      </View>

      {membershipsLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#16a34a" />
        </View>
      ) : !memberships || memberships.length === 0 ? (
        <View className="flex-1 items-center justify-center px-6">
          <Ionicons name="time-outline" size={48} color="#d1d5db" />
          <Text className="text-gray-400 mt-3 text-center">
            Історія з&apos;явиться після приєднання до бонусної програми
          </Text>
        </View>
      ) : (
        <>
          <Text testID="history-filter-summary" numberOfLines={2} className="px-5 pt-3 text-xs text-gray-500">
            {[tenantName, mode === 'purchases' ? 'Покупки' : 'Бонусні операції', mode === 'purchases' ? storeName ?? (storeId ? 'Вибраний магазин' : 'Усі магазини') : null].filter(Boolean).join(' · ')}
          </Text>

          {mode === 'purchases' && selectedTenantId ? (
            <PurchaseHistoryList key={`${selectedTenantId}:${storeId ?? 'all'}`} tenantId={selectedTenantId} storeId={storeId} />
          ) : isLoading ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color="#16a34a" />
            </View>
          ) : isError ? (
            <View className="items-center p-6"><Text>Не вдалося завантажити бонусні операції</Text>
              <TouchableOpacity onPress={() => void refetch()} className="p-3"><Text className="text-green-700">Повторити</Text></TouchableOpacity></View>
          ) : (
            <FlatList
              data={data?.items ?? []}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
              ItemSeparatorComponent={() => <View className="h-2" />}
              ListEmptyComponent={
                <View className="items-center py-16">
                  <Text className="text-gray-400">Ще немає операцій</Text>
                </View>
              }
              ListFooterComponent={
                data && data.totalPages > 1 ? (
                  <View className="flex-row justify-center items-center gap-4 mt-4">
                    <TouchableOpacity disabled={page <= 1} onPress={() => setPage(page - 1)}>
                      <Ionicons name="chevron-back-circle" size={32} color={page <= 1 ? '#d1d5db' : '#16a34a'} />
                    </TouchableOpacity>
                    <Text className="text-gray-500 text-sm">
                      {page} / {data.totalPages}
                    </Text>
                    <TouchableOpacity
                      disabled={page >= data.totalPages}
                      onPress={() => setPage(page + 1)}
                    >
                      <Ionicons
                        name="chevron-forward-circle"
                        size={32}
                        color={page >= data.totalPages ? '#d1d5db' : '#16a34a'}
                      />
                    </TouchableOpacity>
                  </View>
                ) : null
              }
              renderItem={({ item }: { item: LoyaltyLedgerEntry }) => (
                <View className="bg-white rounded-xl p-4">
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 mr-2">
                    <Text className="text-sm font-semibold text-gray-900">
                      {ENTRY_TYPE_LABELS[item.entryType] ?? item.entryType}
                    </Text>
                    <Text className="text-xs text-gray-400 mt-0.5">{formatDate(item.createdAt)}</Text>
                    {item.note ? <Text className="text-xs text-gray-400 mt-0.5">{item.note}</Text> : null}
                  </View>
                  <Text className={`text-base font-bold ${item.amount >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                    {formatMoney(item.amount)} ₴
                  </Text>
                </View>
                </View>
              )}
            />
          )}
          {mode === 'bonuses' && isFetching && !isLoading && (
            <View className="absolute top-16 right-4">
              <ActivityIndicator size="small" color="#16a34a" />
            </View>
          )}
        </>
      )}
      {filtersOpen && memberships?.length ? <HistoryFiltersSheet
        value={{ tenantId: selectedTenantId, storeId, mode }} memberships={memberships}
        onApply={applyFilters} onClose={() => setFiltersOpen(false)} /> : null}
    </SafeAreaView>
  );
}
