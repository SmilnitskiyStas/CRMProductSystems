import { Text, TouchableOpacity, View } from 'react-native';
import { getTierProgressModel } from '../tierProgress';
import type { LoyaltyTierDefinition, LoyaltyTierProgress } from '../types';

export function TierProgressSummary({ progress, nextTier, onOpenProgress }: {
  progress: LoyaltyTierProgress;
  nextTier?: LoyaltyTierDefinition;
  onOpenProgress: () => void;
}) {
  const model = getTierProgressModel(progress, nextTier);
  let description: string;
  if (!progress.nextTierName) {
    description = progress.currentTierId ? 'Ви досягли найвищого рівня' : 'Ранги програми ще не налаштовано';
  } else if (model.mode === 'requirements') {
    description = `До рівня «${progress.nextTierName}»: виконано ${model.completed} з ${model.rows.length} умов`;
    if (model.completed === model.rows.length) description += '. Очікуйте перерахунку рангу.';
  } else if (model.mode === 'rating' && model.targetScore !== null) {
    const remaining = Math.max(0, model.targetScore - progress.compositeScore);
    description = remaining > 0
      ? `До рівня «${progress.nextTierName}»: ${remaining.toFixed(2)} бала рейтингу`
      : 'Поріг рейтингу досягнуто. Очікуйте перерахунку рангу.';
  } else {
    description = model.mode === 'invalid'
      ? 'Магазину потрібно уточнити налаштування наступного рангу.'
      : 'Умови переходу уточнюються. Перегляньте прогрес рангу.';
  }
  return <View>
    <Text className="mt-3 text-sm text-gray-600">{description}</Text>
    <TouchableOpacity accessibilityRole="button" onPress={onOpenProgress} className="mt-3 self-start rounded-xl bg-amber-50 px-4 py-3">
      <Text className="font-semibold text-amber-800">Переглянути умови рангу</Text>
    </TouchableOpacity>
  </View>;
}
