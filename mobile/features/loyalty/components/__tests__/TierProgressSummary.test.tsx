import { fireEvent, render } from '@testing-library/react-native';
import { TierProgressSummary } from '../TierProgressSummary';
import type { LoyaltyTierProgress } from '../../types';

const progress: LoyaltyTierProgress = {
  currentTierId: null, currentTierName: null, nextTierId: 'bronze', nextTierName: 'Бронза',
  compositeScore: 3, scoreToNextTier: 0, accrualMultiplier: 1, discountPercent: 1,
  nextTierRequirements: {
    requireCompletedProfile: true, minMembershipDays: 365, minEarnedBonuses: null,
    minCashSpend: null, minBonusSpend: null, minPurchaseCount: null, minReviewCount: null,
  },
  metrics: { profileCompleted: false, membershipDays: 72, earnedBonuses: 0, cashSpend: 0, bonusSpend: 0, purchaseCount: 0, reviewCount: 0 },
};

test('shows remaining conditions instead of a misleading zero-point gap', async () => {
  const openProgress = jest.fn();
  const screen = await render(<TierProgressSummary progress={progress} onOpenProgress={openProgress} />);
  expect(screen.getByText('До рівня «Бронза»: виконано 0 з 2 умов')).toBeOnTheScreen();
  expect(screen.queryByText(/0\.00 бала/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Переглянути умови рангу' }));
  expect(openProgress).toHaveBeenCalledTimes(1);
});

test('completed conditions await recalculation rather than promising an immediate rank', async () => {
  const ready = { ...progress, metrics: { ...progress.metrics!, profileCompleted: true, membershipDays: 365 } };
  const screen = await render(<TierProgressSummary progress={ready} onOpenProgress={jest.fn()} />);
  expect(screen.getByText(/виконано 2 з 2 умов\. Очікуйте перерахунку/)).toBeOnTheScreen();
});

test('a missing tier configuration is not called the highest rank', async () => {
  const screen = await render(<TierProgressSummary progress={{ ...progress, nextTierId: null, nextTierName: null }} onOpenProgress={jest.fn()} />);
  expect(screen.getByText('Ранги програми ще не налаштовано')).toBeOnTheScreen();
});

test('detects invalid legacy thresholds instead of asking for impossible RFM points', async () => {
  const screen = await render(<TierProgressSummary progress={{ ...progress, nextTierRequirements: null, scoreToNextTier: 97 }} onOpenProgress={jest.fn()} />);
  expect(screen.getByText('Магазину потрібно уточнити налаштування наступного рангу.')).toBeOnTheScreen();
});

test('uses rating progress only when explicit conditions are absent', async () => {
  const screen = await render(<TierProgressSummary progress={{ ...progress, nextTierRequirements: null, scoreToNextTier: 1 }} onOpenProgress={jest.fn()} />);
  expect(screen.getByText('До рівня «Бронза»: 1.00 бала рейтингу')).toBeOnTheScreen();
});
