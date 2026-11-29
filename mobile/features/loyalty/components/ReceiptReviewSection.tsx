import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { useCreatePurchaseReview, useMyReviews } from '@/features/purchase-reviews/hooks';
import type { PurchaseReview } from '@/features/purchase-reviews/types';

export function ReceiptReviewSection({ tenantId, purchaseId }: { tenantId: string; purchaseId: string }) {
  const reviews = useMyReviews(tenantId);
  const createReview = useCreatePurchaseReview();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState<PurchaseReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const existing = submitted ?? reviews.data?.items.find((review) => review.posTransactionId === purchaseId);

  function submit() {
    if (createReview.isPending || existing) return;
    setError(null);
    createReview.mutate({ tenantId, posTransactionId: purchaseId, rating, comment: comment.trim() || undefined }, {
      onSuccess: (review) => setSubmitted(review),
      onError: (cause) => setError((cause as { response?: { data?: { error?: string } } })?.response?.data?.error
        ?? 'Не вдалося надіслати відгук. Спробуйте ще раз.'),
    });
  }

  return <View className="mt-5 rounded-2xl bg-white p-4">
    <Text className="text-base font-bold text-gray-900">Ваш відгук про покупку</Text>
    {existing ? <View className="mt-3">
      <Text className="font-semibold text-green-700">Відгук надіслано · {existing.rating}/5</Text>
      {existing.comment ? <Text className="mt-2 text-gray-700">{existing.comment}</Text> : null}
      {existing.replyText ? <View className="mt-3 rounded-xl bg-gray-50 p-3">
        <Text className="text-sm font-semibold text-gray-700">Відповідь магазину</Text>
        <Text className="mt-1 text-gray-600">{existing.replyText}</Text>
      </View> : null}
    </View> : reviews.isLoading ? <ActivityIndicator accessibilityLabel="Завантаження відгуку" color="#16a34a" className="my-4" />
      : reviews.isError ? <View className="mt-3">
        <Text className="text-gray-600">Не вдалося перевірити наявність відгуку</Text>
        <Pressable accessibilityRole="button" onPress={() => void reviews.refetch()} className="mt-2 min-h-11 justify-center">
          <Text className="font-semibold text-green-700">Повторити</Text>
        </Pressable>
      </View> : <>
        <Text className="mt-3 text-sm text-gray-600">Оцініть покупку</Text>
        <View className="mt-2 flex-row gap-2">
          {[1, 2, 3, 4, 5].map((star) => <Pressable key={star} accessibilityRole="button"
            accessibilityLabel={`Оцінка ${star} з 5`} accessibilityState={{ selected: rating === star, disabled: createReview.isPending }}
            disabled={createReview.isPending} onPress={() => setRating(star)} className="h-11 w-11 items-center justify-center">
            <Text style={{ color: star <= rating ? '#d97706' : '#9ca3af', fontSize: 30 }}>{star <= rating ? '★' : '☆'}</Text>
          </Pressable>)}
        </View>
        <TextInput accessibilityLabel="Коментар до чека" value={comment} onChangeText={setComment}
          editable={!createReview.isPending} multiline placeholder="Напишіть коментар (необов’язково)"
          textAlignVertical="top" className="mt-3 min-h-24 rounded-xl border border-gray-200 p-3 text-gray-900" />
        {error ? <Text accessibilityRole="alert" className="mt-2 text-sm text-red-600">{error}</Text> : null}
        <Pressable accessibilityRole="button" disabled={createReview.isPending}
          accessibilityState={{ disabled: createReview.isPending }} onPress={submit}
          className="mt-3 min-h-11 items-center justify-center rounded-xl bg-green-700 p-3">
          <Text className="font-semibold text-white">{createReview.isPending ? 'Надсилання…' : 'Надіслати відгук'}</Text>
        </Pressable>
      </>}
  </View>;
}
