import type { LoyaltyMember } from './types';
import type { PromotionMembership } from './promotions/engine';

/** Shared by checkout preview and the main-process receipt calculation. */
export function loyaltyContext(member: LoyaltyMember | null | undefined): PromotionMembership | null {
  return member?.membershipId && member.loyaltyEnabled !== false
    ? { id: member.membershipId, tierId: member.tierId, tierPercent: member.tierDiscountPercent ?? 0 }
    : null;
}
