import type { ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useConsumerReceipt } from '../hooks/useLoyalty';
import type { ConsumerReceipt } from '../types';
import { ReceiptReviewSection } from './ReceiptReviewSection';

const money = (amount: number) => amount.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function ReceiptContent({ receipt, children }: { receipt: ConsumerReceipt; children?: ReactNode }) {
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
    <Text className="text-xl font-bold text-gray-900">{receipt.storeName}</Text>
    {receipt.storeAddress ? <Text className="mt-1 text-gray-500">{receipt.storeAddress}</Text> : null}
    <Text className="mt-3 font-semibold text-gray-900">Чек №{receipt.receiptNumber}</Text>
    <Text className="mt-1 text-sm text-gray-500">{new Date(receipt.createdAt).toLocaleString('uk-UA')}</Text>
    <View className="my-5 rounded-2xl bg-white p-4">
      <Text className="mb-3 text-base font-bold text-gray-900">Придбані товари</Text>
      {receipt.items.length === 0 ? <Text className="text-gray-500">
        Товарні позиції для цього чека не збережені. Склад покупки та розмір знижки недоступні.
      </Text> : receipt.items.map((item) => <View key={item.id} testID={`receipt-item-${item.id}`} className="border-b border-gray-100 py-3">
        <Text className="font-semibold text-gray-900">{item.productName}</Text>
        <View className="mt-2 flex-row justify-between gap-3">
          <Text className="flex-1 text-gray-600">{item.quantity.toLocaleString('uk-UA', { maximumFractionDigits: 6 })} {item.unit ?? 'од.'} × {money(item.unitPriceAfterDiscount)} ₴</Text>
          <Text className="font-bold text-gray-900">{money(item.lineTotal)} ₴</Text>
        </View>
        {item.discountTotal > 0 ? <>
          <Text className="mt-1 text-sm text-gray-500">Ціна без знижки: {money(item.unitPrice)} ₴ / {item.unit ?? 'од.'}</Text>
          <Text className="mt-1 text-sm font-semibold text-green-700">Знижка на позицію: −{money(item.discountTotal)} ₴</Text>
        </> : null}
        {item.promotionLabel ? <Text className="mt-1 text-sm text-green-700">{item.promotionLabel}</Text> : null}
      </View>)}
    </View>
    <View className="gap-3 rounded-2xl bg-white p-4">
      {receipt.totalBeforeDiscount !== null ? <TotalRow label="Сума без знижок" value={`${money(receipt.totalBeforeDiscount)} ₴`} /> : null}
      {receipt.discountTotal !== null ? receipt.discountTotal > 0
        ? <TotalRow label="Знижка на товари" value={`−${money(receipt.discountTotal)} ₴`} />
        : <Text className="text-sm text-gray-500">Знижки не застосовувалися</Text> : null}
      {receipt.totalAfterDiscount !== null ? <TotalRow label="Разом за товари" value={`${money(receipt.totalAfterDiscount)} ₴`} /> : null}
      {receipt.bonusPaymentAmount !== null ? <TotalRow label="Оплачено бонусами" value={`${money(receipt.bonusPaymentAmount)} ₴`} /> : null}
      <TotalRow label="Оплачено грошима" value={`${money(receipt.amountPaid)} ₴`} />
      <TotalRow label="Нараховано бонусів" value={`+${money(receipt.bonusesAccrued)}`} />
      {receipt.bonusesRedeemed > 0 ? <TotalRow label="Списано бонусів" value={`−${money(receipt.bonusesRedeemed)}`} /> : null}
    </View>
    {children}
  </ScrollView>;
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return <View className="flex-row justify-between gap-3"><Text className="flex-1 text-gray-600">{label}</Text><Text className="font-bold text-gray-900">{value}</Text></View>;
}

export function ConsumerReceiptModal({ tenantId, purchaseId, canReview = false, onClose }: {
  tenantId: string; purchaseId: string; canReview?: boolean; onClose: () => void;
}) {
  const query = useConsumerReceipt(tenantId, purchaseId);
  const notFound = (query.error as { response?: { status?: number } } | null)?.response?.status === 404;
  return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
    <SafeAreaView className="flex-1 bg-gray-50">
      <View className="flex-row items-center border-b border-gray-200 bg-white p-4">
        <Pressable accessibilityRole="button" accessibilityLabel="Назад до покупок" onPress={onClose} className="mr-4 min-h-11 justify-center px-2">
          <Text className="font-semibold text-green-700">Назад</Text>
        </Pressable>
        <Text className="text-xl font-bold text-gray-900">Деталі чека</Text>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {query.isLoading ? <ActivityIndicator accessibilityLabel="Завантаження чека" className="my-10" color="#16a34a" />
        : query.isError || !query.data ? <View className="items-center p-6">
          <Text className="text-center text-gray-600">{notFound ? 'Чек недоступний або не належить вашому акаунту' : 'Не вдалося завантажити чек'}</Text>
          <Pressable accessibilityRole="button" onPress={() => void query.refetch()} className="mt-3 p-3">
            <Text className="font-semibold text-green-700">Повторити</Text>
          </Pressable>
        </View> : <ReceiptContent receipt={query.data}>
          {canReview ? <ReceiptReviewSection key={`${tenantId}:${purchaseId}`} tenantId={tenantId} purchaseId={purchaseId} /> : null}
        </ReceiptContent>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}
