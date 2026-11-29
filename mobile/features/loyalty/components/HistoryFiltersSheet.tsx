import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAndroidKeyboardInset } from '@/features/keyboard/useAndroidKeyboardInset';
import { useAvailableNetworks } from '../hooks/useLoyalty';
import type { LoyaltyMembershipSummary } from '../types';
import { HistoryFilterDropdown } from './HistoryFilterDropdown';

export interface HistoryFilters {
  tenantId: string | null;
  storeId: string | null;
  mode: 'purchases' | 'bonuses';
}

export function HistoryFiltersSheet({ value, memberships, onApply, onClose }: {
  value: HistoryFilters;
  memberships: LoyaltyMembershipSummary[];
  onApply: (filters: HistoryFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const [expanded, setExpanded] = useState<'network' | 'store' | null>(null);
  const keyboardInset = useAndroidKeyboardInset();
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (!keyboardInset || !expanded) return;
    const timer = setTimeout(() => {
      if (expanded === 'store') scrollRef.current?.scrollToEnd({ animated: true });
      else scrollRef.current?.scrollTo({ y: 0, animated: true });
    }, 100);
    return () => clearTimeout(timer);
  }, [keyboardInset, expanded]);
  const networks = useAvailableNetworks();
  const stores = networks.data?.find((network) => network.tenantId === draft.tenantId)?.stores ?? [];
  const choices = [{ storeId: null, storeName: 'Усі магазини' }, ...stores];

  return <Modal visible transparent animationType="slide" onRequestClose={onClose}>
    <View testID="history-filters-keyboard-container" style={{ flex: 1, paddingBottom: keyboardInset }}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1 }}
      className="justify-end bg-black/40">
      <Pressable accessibilityRole="button" accessibilityLabel="Закрити налаштування історії поза панеллю"
        onPress={onClose} style={{ position: 'absolute', inset: 0 }} />
      <SafeAreaView edges={['bottom']} className="rounded-t-3xl bg-white" style={{ maxHeight: '85%' }}>
        <View className="flex-row items-center justify-between border-b border-gray-100 px-5 py-3">
          <Text className="text-lg font-bold text-gray-900">Налаштування історії</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Закрити налаштування історії" onPress={onClose}
            className="min-h-11 min-w-11 items-center justify-center">
            <Text className="text-2xl text-gray-500">×</Text>
          </Pressable>
        </View>
        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 20 }}>
          <Text className="mb-2 font-bold text-gray-900">Мережа</Text>
          <HistoryFilterDropdown label="Мережа" value={draft.tenantId}
            options={memberships.map((membership) => ({ value: membership.tenantId, label: membership.tenantName }))}
            expanded={expanded === 'network'} onToggle={() => setExpanded(expanded === 'network' ? null : 'network')}
            onSelect={(tenantId) => {
              setDraft((current) => current.tenantId === tenantId ? current : { ...current, tenantId, storeId: null });
              setExpanded(null);
            }} />
          <Text className="mb-2 mt-5 font-bold text-gray-900">Тип історії</Text>
          <Choice label="Покупки" selected={draft.mode === 'purchases'} onPress={() => { setDraft({ ...draft, mode: 'purchases' }); setExpanded(null); }} />
          <Choice label="Бонусні операції" selected={draft.mode === 'bonuses'} onPress={() => { setDraft({ ...draft, mode: 'bonuses' }); setExpanded(null); }} />
          {draft.mode === 'purchases' ? <>
            <Text className="mb-2 mt-5 font-bold text-gray-900">Магазин</Text>
            <HistoryFilterDropdown label="Магазин" value={draft.storeId}
              options={choices.map((store) => ({ value: store.storeId, label: store.storeName }))}
              expanded={expanded === 'store'} onToggle={() => setExpanded(expanded === 'store' ? null : 'store')}
              onSelect={(storeId) => { setDraft({ ...draft, storeId }); setExpanded(null); }} />
            {networks.isLoading ? <ActivityIndicator accessibilityLabel="Завантаження магазинів" color="#16a34a" /> : null}
            {networks.isError ? <Pressable accessibilityRole="button" onPress={() => void networks.refetch()} className="min-h-11 justify-center py-3">
              <Text className="text-gray-600">Не вдалося завантажити магазини. Повторити</Text>
            </Pressable> : null}
          </> : <Text className="mt-3 text-sm text-gray-500">Бонусні операції відображаються для всієї вибраної мережі.</Text>}
        </ScrollView>
        <View className="flex-row gap-3 border-t border-gray-100 px-5 py-4">
          <Pressable accessibilityRole="button" onPress={onClose} className="min-h-11 flex-1 items-center justify-center rounded-xl bg-gray-100 p-3">
            <Text className="font-semibold text-gray-700">Скасувати</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!draft.tenantId} accessibilityState={{ disabled: !draft.tenantId }}
            onPress={() => onApply({ ...draft, storeId: draft.mode === 'purchases' && stores.some((store) => store.storeId === draft.storeId) ? draft.storeId : null })}
            className="min-h-11 flex-1 items-center justify-center rounded-xl bg-green-700 p-3">
            <Text className="font-semibold text-white">Застосувати</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
    </View>
  </Modal>;
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }}
    onPress={onPress} className={`mb-2 min-h-11 flex-row items-center rounded-xl px-3 py-2 ${selected ? 'bg-green-50' : 'bg-gray-50'}`}>
    <Text className="mr-3 text-lg text-green-700">{selected ? '●' : '○'}</Text>
    <Text className={`flex-1 ${selected ? 'font-semibold text-green-800' : 'text-gray-700'}`}>{label}</Text>
  </Pressable>;
}
