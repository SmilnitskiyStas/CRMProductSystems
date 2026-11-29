import type { UpsertTierRequest } from '../types';

export const TIER_REQUIREMENT_FIELDS = [
  { key: 'minMembershipDays', unit: 'daysUnit', step: 1 },
  { key: 'minEarnedBonuses', unit: 'pointsUnit', step: 0.01 },
  { key: 'minCashSpend', unit: 'currencyUnit', step: 0.01 },
  { key: 'minBonusSpend', unit: 'pointsUnit', step: 0.01 },
  { key: 'minPurchaseCount', unit: 'purchasesUnit', step: 1 },
  { key: 'minReviewCount', unit: 'reviewsUnit', step: 1 },
] as const;

type Rules = Partial<Pick<UpsertTierRequest, 'requireCompletedProfile' | 'minCompositeScore' | typeof TIER_REQUIREMENT_FIELDS[number]['key']>>;

export function hasTierRequirements(tier: Rules): boolean {
  return tier.requireCompletedProfile === true || TIER_REQUIREMENT_FIELDS.some(({ key }) => tier[key] != null);
}

export function hasInvalidTierRating(tier: Rules): boolean {
  return !hasTierRequirements(tier) && (tier.minCompositeScore ?? 0) > 5;
}

type Requirement = { key: 'requireCompletedProfile' }
  | (typeof TIER_REQUIREMENT_FIELDS[number] & { value: number });

export function getTierRequirements(tier: Rules): Requirement[] {
  const conditions: Requirement[] = [];
  if (tier.requireCompletedProfile) conditions.push({ key: 'requireCompletedProfile' });
  for (const field of TIER_REQUIREMENT_FIELDS) {
    const value = tier[field.key];
    if (value != null) conditions.push({ ...field, value });
  }
  return conditions;
}
