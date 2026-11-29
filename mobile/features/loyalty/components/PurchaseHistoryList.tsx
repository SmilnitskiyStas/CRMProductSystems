import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { useConsumerPurchases } from '../hooks/useLoyalty';
import { ConsumerReceiptModal } from './ConsumerReceiptModal';
import type { ConsumerPurchase } from '../types';

const money = (amount: number) => amount.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function PurchaseHistoryList({ tenantId, storeId = null }: { tenantId: string; storeId?: string | null }) {
  const [page, setPage] = useState(1);
  const [receipt, setReceipt] = useState<ConsumerPurchase | null>(null);
  const purchases = useConsumerPurchases(tenantId, storeId, page);

  return <View className="flex-1">
    {purchases.isLoading ? <ActivityIndicator accessibilityLabel="Завантаження покупок" color="#16a34a" className="my-8" />
      : purchases.isError ? <View className="items-center p-6">
        <Text className="text-center text-gray-600">Не вдалося завантажити покупки</Text>
        <Pressable accessibilityRole="button" onPress={() => void purchases.refetch()} className="mt-3 p-3">
          <Text className="font-semibold text-green-700">Повторити</Text>
        </Pressable>
      </View> : <FlatList
        data={purchases.data?.items ?? []} keyExtractor={(item) => item.id}
        refreshing={purchases.isFetching} onRefresh={() => void purchases.refetch()}
        contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 8 }}
        ListEmptyComponent={<Text className="py-12 text-center text-gray-500">
          {storeId ? 'У цьому магазині ще немає покупок' : 'У цій мережі ще немає покупок'}
        </Text>}
        renderItem={({ item }) => <Pressable accessibilityRole="button"
          accessibilityLabel={`Чек ${item.receiptNumber}, ${item.storeName}, ${money(item.amountPaid)} грн`}
          accessibilityHint="Відкрити товари та підсумки чека"
          onPress={() => setReceipt(item)} className="rounded-xl bg-white p-3" testID={`purchase-${item.id}`}>
          <View className="flex-row items-center justify-between gap-3">
            <Text numberOfLines={1} className="flex-1 text-sm font-bold text-gray-900">{item.storeName}</Text>
            <Text className="text-base font-bold text-gray-900">{money(item.amountPaid)} ₴</Text>
          </View>
          <Text className="mt-1 text-xs text-gray-500">{new Date(item.createdAt).toLocaleString('uk-UA', {
            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
          })}</Text>
          {item.bonusesAccrued > 0 || item.bonusesRedeemed > 0 ? <Text className="mt-1 text-xs text-gray-500">
            Бонуси: +{money(item.bonusesAccrued)}{item.bonusesRedeemed > 0 ? ` / −${money(item.bonusesRedeemed)}` : ''}
          </Text> : null}
        </Pressable>}
        ListFooterComponent={purchases.data && purchases.data.totalPages > 1 ? <View className="mt-4 flex-row items-center justify-center gap-4">
          <Pressable accessibilityRole="button" disabled={page <= 1 || purchases.isFetching} onPress={() => setPage(page - 1)} className="p-3">
            <Text className={page <= 1 ? 'text-gray-400' : 'text-green-700'}>Назад</Text>
          </Pressable>
          <Text>{page} / {purchases.data.totalPages}</Text>
          <Pressable accessibilityRole="button" disabled={page >= purchases.data.totalPages || purchases.isFetching} onPress={() => setPage(page + 1)} className="p-3">
            <Text className={page >= purchases.data.totalPages ? 'text-gray-400' : 'text-green-700'}>Далі</Text>
          </Pressable>
        </View> : null}
      />}
    {receipt ? <ConsumerReceiptModal tenantId={tenantId} purchaseId={receipt.id} canReview={receipt.canReview}
      onClose={() => setReceipt(null)} /> : null}
  </View>;
}
