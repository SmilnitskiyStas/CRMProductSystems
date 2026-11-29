// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getTierRequirements, hasInvalidTierRating, hasTierRequirements } from './tierRequirements';

describe('business-specific tier conditions', () => {
  it('allows combined requirements to replace an unused legacy rating threshold', () => {
    const rules = { minCompositeScore: 100, minPurchaseCount: 5, minCashSpend: 1000, requireCompletedProfile: true };
    expect(hasTierRequirements(rules)).toBe(true);
    expect(hasInvalidTierRating(rules)).toBe(false);
    expect(getTierRequirements(rules)).toHaveLength(3);
  });

  it.each([100, 500])('rejects an unreachable rating %i when no explicit conditions are selected', (minCompositeScore) => {
    expect(hasInvalidTierRating({ minCompositeScore })).toBe(true);
  });

  it('keeps a valid rating available for businesses choosing that progression model', () => {
    expect(hasInvalidTierRating({ minCompositeScore: 4.5 })).toBe(false);
    expect(hasTierRequirements({ minCompositeScore: 4.5, minCashSpend: null })).toBe(false);
  });

  it('distinguishes a configured zero threshold from a disabled condition', () => {
    expect(hasTierRequirements({ minPurchaseCount: 0 })).toBe(true);
    expect(getTierRequirements({ minPurchaseCount: 0 })).toHaveLength(1);
    expect(getTierRequirements({ minPurchaseCount: null })).toEqual([]);
  });
});
