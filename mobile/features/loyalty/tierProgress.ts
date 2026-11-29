import type { LoyaltyTierDefinition, LoyaltyTierProgress, LoyaltyTierProgressMetrics, LoyaltyTierRequirements } from './types';

type Requirements = Partial<LoyaltyTierRequirements>;
type MetricKey = Exclude<keyof LoyaltyTierProgressMetrics, 'profileCompleted'>;

export interface TierRequirementProgress {
  key: string;
  title: string;
  actual: number | null;
  target: number;
  unit: 'count' | 'days' | 'money' | 'bonuses' | 'profile';
  remaining: number | null;
  complete: boolean;
  percent: number | null;
}

const numericRequirements: {
  requirement: Exclude<keyof LoyaltyTierRequirements, 'requireCompletedProfile'>;
  metric: MetricKey;
  title: string;
  unit: TierRequirementProgress['unit'];
}[] = [
  { requirement: 'minMembershipDays', metric: 'membershipDays', title: 'Дні участі у програмі', unit: 'days' },
  { requirement: 'minEarnedBonuses', metric: 'earnedBonuses', title: 'Нараховані бонуси за покупки', unit: 'bonuses' },
  { requirement: 'minCashSpend', metric: 'cashSpend', title: 'Сума покупок', unit: 'money' },
  { requirement: 'minBonusSpend', metric: 'bonusSpend', title: 'Використані бонуси', unit: 'bonuses' },
  { requirement: 'minPurchaseCount', metric: 'purchaseCount', title: 'Покупки з бонусною карткою', unit: 'count' },
  { requirement: 'minReviewCount', metric: 'reviewCount', title: 'Відгуки', unit: 'count' },
];

/** Mirrors the worker: explicit requirements replace the legacy score threshold,
 * and every configured requirement must be met. A zero threshold is still configured. */
export function hasExplicitTierRequirements(requirements: Requirements): boolean {
  return requirements.requireCompletedProfile === true || numericRequirements.some(
    ({ requirement }) => requirements[requirement] != null,
  );
}

export function buildTierRequirementRows(
  requirements: Requirements, metrics?: LoyaltyTierProgressMetrics | null,
): TierRequirementProgress[] {
  const rows: TierRequirementProgress[] = [];
  if (requirements.requireCompletedProfile) {
    const actual = typeof metrics?.profileCompleted === 'boolean' ? Number(metrics.profileCompleted) : null;
    rows.push(makeRow('profileCompleted', 'Заповнений профіль: ім’я та email', actual, 1, 'profile'));
  }
  for (const { requirement, metric, title, unit } of numericRequirements) {
    const target = requirements[requirement];
    if (target == null) continue;
    const value = metrics?.[metric];
    const actual = typeof value === 'number' && Number.isFinite(value) ? value : null;
    rows.push(makeRow(requirement, title, actual, target, unit));
  }
  return rows;
}

function makeRow(
  key: string, title: string, actual: number | null, target: number, unit: TierRequirementProgress['unit'],
): TierRequirementProgress {
  const remaining = actual === null ? null : Math.max(0, target - actual);
  return {
    key, title, actual, target, unit, remaining,
    complete: remaining === 0,
    percent: actual === null ? null : target <= 0 ? 100 : Math.min(100, Math.max(0, actual / target * 100)),
  };
}

export function getTierProgressModel(progress: LoyaltyTierProgress, nextTier?: LoyaltyTierDefinition) {
  const requirements = progress.nextTierRequirements ?? nextTier;
  if (requirements && hasExplicitTierRequirements(requirements)) {
    const rows = buildTierRequirementRows(requirements, progress.metrics);
    const completed = rows.filter((row) => row.complete).length;
    // Show the closest condition only as a per-row bar; the overall bar is the share
    // of completed conditions, never an average of incompatible units (UAH, days, etc.).
    return { mode: 'requirements' as const, rows, completed, percent: completed / rows.length * 100, targetScore: null };
  }
  const scoreGap = progress.scoreToNextTier;
  const targetScore = nextTier?.minCompositeScore ?? (scoreGap == null ? null : progress.compositeScore + scoreGap);
  if (targetScore === null)
    return { mode: 'unavailable' as const, rows: [], completed: 0, percent: null, targetScore: null };
  // The nightly RFM rating is the average of three scores in [1, 5]. Old 100/500
  // thresholds cannot be achieved; do not present them as a shopper's unfinished task.
  if (targetScore > 5)
    return { mode: 'invalid' as const, rows: [], completed: 0, percent: null, targetScore };
  return {
    mode: 'rating' as const, rows: [], completed: 0,
    percent: targetScore <= 0 ? 100 : Math.min(100, Math.max(0, progress.compositeScore / targetScore * 100)),
    targetScore,
  };
}

const numberFormat = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 });
export function formatTierRequirementValue(value: number, unit: TierRequirementProgress['unit']): string {
  const formatted = numberFormat.format(value);
  return unit === 'money' ? `${formatted} грн` : unit === 'bonuses' ? `${formatted} бонусів`
    : unit === 'days' ? `${formatted} дн.` : formatted;
}

export function getTierRequirementAction(row: TierRequirementProgress): string {
  if (row.actual === null) return 'Показник ще не оновлено';
  if (row.complete) return 'Виконано';
  if (row.unit === 'profile') return 'Додайте ім’я та email у профілі';
  const remaining = formatTierRequirementValue(row.remaining!, row.unit);
  switch (row.key) {
    case 'minMembershipDays': return `Залишайтеся у програмі ще ${remaining}`;
    case 'minEarnedBonuses': return `Отримайте ще ${remaining} за покупки`;
    case 'minCashSpend': return `Зробіть покупки ще на ${remaining}`;
    case 'minBonusSpend': return `Використайте ще ${remaining} під час покупок`;
    case 'minPurchaseCount': return `Залишилося покупок: ${remaining}`;
    case 'minReviewCount': return `Залишилося відгуків: ${remaining}`;
    default: return `Залишилося: ${remaining}`;
  }
}
