import { buildTierRequirementRows, formatTierRequirementValue, getTierProgressModel, getTierRequirementAction } from '../tierProgress';
import type { LoyaltyTierDefinition, LoyaltyTierProgress } from '../types';

const base: LoyaltyTierProgress = {
  currentTierId: 'bronze', currentTierName: 'Бронза', nextTierId: 'silver', nextTierName: 'Срібло',
  accrualMultiplier: 1, discountPercent: 1, compositeScore: 0, scoreToNextTier: 100,
  metrics: { profileCompleted: false, membershipDays: 3, earnedBonuses: 20, cashSpend: 450, bonusSpend: 0, purchaseCount: 2, reviewCount: 0 },
};
const silver: LoyaltyTierDefinition = {
  id: 'silver', name: 'Срібло', sortOrder: 1, minCompositeScore: 100, accrualMultiplier: 2, discountPercent: 2,
};

describe('next-tier progress matches the nightly qualification rules', () => {
  test('explicit conditions replace the score threshold and all must be completed', () => {
    const tier = { ...silver, minPurchaseCount: 2, minCashSpend: 1000, requireCompletedProfile: true };
    const model = getTierProgressModel(base, tier);
    expect(model.mode).toBe('requirements');
    expect(model.completed).toBe(1);
    expect(model.rows).toHaveLength(3);
    expect(model.percent).toBeCloseTo(100 / 3);
    expect(model.rows.find((row) => row.key === 'minCashSpend')).toMatchObject({ remaining: 550, percent: 45, complete: false });
    expect(model.rows.find((row) => row.key === 'profileCompleted')?.complete).toBe(false);
  });

  test('finishing explicit conditions is not blocked by an unused legacy score gap', () => {
    const model = getTierProgressModel(base, { ...silver, minPurchaseCount: 2, minMembershipDays: 3 });
    expect(model.mode).toBe('requirements');
    expect(model.completed).toBe(2);
    expect(model.percent).toBe(100);
  });

  test('zero thresholds still count as configured conditions, as in the worker', () => {
    const model = getTierProgressModel(base, { ...silver, minCashSpend: 0 });
    expect(model.mode).toBe('requirements');
    expect(model.completed).toBe(1);
  });

  test.each([100, 500])('does not present the unreachable legacy rating %i as a shopper task', (target) => {
    expect(getTierProgressModel(base, { ...silver, minCompositeScore: target }).mode).toBe('invalid');
  });

  test('legacy thresholds within the RFM scale are shown as rating, not bonuses', () => {
    const model = getTierProgressModel({ ...base, compositeScore: 2 }, { ...silver, minCompositeScore: 4 });
    expect(model).toMatchObject({ mode: 'rating', percent: 50, targetScore: 4 });
  });

  test('uses server-provided requirements when the full ladder is unavailable', () => {
    const model = getTierProgressModel({ ...base, nextTierRequirements: {
      requireCompletedProfile: false, minMembershipDays: null, minEarnedBonuses: null,
      minCashSpend: null, minBonusSpend: null, minPurchaseCount: 5, minReviewCount: null,
    } });
    expect(model.rows[0]).toMatchObject({ target: 5, actual: 2, remaining: 3 });
    expect(getTierRequirementAction(model.rows[0])).toBe('Залишилося покупок: 3');
  });

  test('missing snapshots are not mistaken for zero progress or completed requirements', () => {
    const rows = buildTierRequirementRows({ minPurchaseCount: 5, requireCompletedProfile: true }, null);
    expect(rows.every((row) => row.actual === null && row.percent === null && !row.complete)).toBe(true);
    expect(getTierRequirementAction(rows[0])).toBe('Показник ще не оновлено');
    expect(getTierProgressModel({ ...base, scoreToNextTier: null }).mode).toBe('unavailable');
  });

  test('formats integer counts separately from money and bonus units', () => {
    expect(formatTierRequirementValue(2, 'count')).toBe('2');
    expect(formatTierRequirementValue(450.5, 'money')).toBe('450,5 грн');
    expect(getTierRequirementAction(buildTierRequirementRows({ requireCompletedProfile: true }, base.metrics)[0]))
      .toBe('Додайте ім’я та email у профілі');
  });
});
