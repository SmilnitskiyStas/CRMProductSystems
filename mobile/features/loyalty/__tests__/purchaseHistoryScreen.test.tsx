import { fireEvent, render } from '@testing-library/react-native';
import HistoryScreen from '../../../app/(personal)/history';
import { useLoyaltyUiStore } from '../store';
import { useConsumerPurchases } from '../hooks/useLoyalty';
import { useAndroidKeyboardInset } from '@/features/keyboard/useAndroidKeyboardInset';

jest.mock('@/features/keyboard/useAndroidKeyboardInset', () => ({ useAndroidKeyboardInset: jest.fn(() => 0) }));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual<typeof import('react-native')>('react-native').View,
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../hooks/useLoyalty', () => ({
  useMemberships: () => ({ data: [
    { membershipId: 'membership', tenantId: 'network', tenantName: 'Мережа А' },
    { membershipId: 'membership-b', tenantId: 'network-b', tenantName: 'Мережа Б' },
  ], isLoading: false }),
  useAutoSelectMembership: () => jest.requireActual<typeof import('../store')>('../store').useLoyaltyUiStore((state) => state.selectedTenantId),
  useLoyaltyHistory: () => ({ data: { items: [{ id: 'entry', entryType: 'manual_adjustment', amount: 5,
    createdAt: '2026-10-20T12:00:00Z', posTransactionId: null, note: 'Ручне коригування' }] }, isLoading: false }),
  useAvailableNetworks: () => ({ data: [
    { tenantId: 'network', stores: [{ storeId: 'store', storeName: 'М4' }, { storeId: 'other', storeName: 'М3' }] },
    { tenantId: 'network-b', stores: [{ storeId: 'store-b', storeName: 'Магазин Б' }] },
  ] }),
  useConsumerPurchases: jest.fn(() => ({ data: { items: [{ id: 'purchase', storeId: 'store', storeName: 'М4',
    receiptNumber: 'TEST-1', createdAt: '2026-10-20T12:00:00Z', amountPaid: 100,
    bonusesAccrued: 2, bonusesRedeemed: 0, canReview: true }] }, isLoading: false, isFetching: false })),
}));
jest.mock('@/features/purchase-reviews/hooks', () => ({
  useMyReviews: () => ({ data: { items: [] } }),
  useCreatePurchaseReview: () => ({ mutate: jest.fn() }),
}));

beforeEach(() => {
  useLoyaltyUiStore.setState({ selectedTenantId: 'network' });
  jest.mocked(useAndroidKeyboardInset).mockReturnValue(0);
});

test('reserves space above the Android keyboard for the filters panel', async () => {
  jest.mocked(useAndroidKeyboardInset).mockReturnValue(300);
  const screen = await render(<HistoryScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Налаштування історії покупок' }));
  expect(screen.getByTestId('history-filters-keyboard-container')).toHaveStyle({ paddingBottom: 300 });
});

test('hides the selection blocks and switches history type only after applying the panel', async () => {
  const screen = await render(<HistoryScreen />);
  expect(screen.getByText('Історія покупок')).toBeOnTheScreen();
  expect(screen.getByTestId('purchase-purchase')).toBeOnTheScreen();
  expect(screen.queryByText('Ручне коригування')).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('tab')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Налаштування історії покупок' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Бонусні операції' }));
  expect(screen.getByTestId('purchase-purchase')).toBeOnTheScreen();
  expect(screen.queryByRole('radio', { name: 'М4' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Застосувати' }));
  expect(screen.queryByTestId('purchase-purchase')).toBeNull();
  expect(screen.getByText('Ручне коригування')).toBeOnTheScreen();
  expect(screen.queryByText('Налаштування історії')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Налаштування історії покупок' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Покупки' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Застосувати' }));
  expect(screen.getByTestId('purchase-purchase')).toBeOnTheScreen();
});

test('applies the store filter from the panel and displays a compact summary', async () => {
  const screen = await render(<HistoryScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Налаштування історії покупок' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Магазин' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'М3' }));
  expect(jest.mocked(useConsumerPurchases).mock.calls.at(-1)?.slice(0, 2)).toEqual(['network', null]);
  await fireEvent.press(screen.getByRole('button', { name: 'Застосувати' }));
  expect(jest.mocked(useConsumerPurchases).mock.calls.at(-1)).toEqual(['network', 'other', 1]);
  expect(screen.getByTestId('history-filter-summary')).toHaveTextContent('Мережа А · Покупки · М3');
});

test('changing the draft network clears its store and cancelling does not change active filters', async () => {
  const screen = await render(<HistoryScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Налаштування історії покупок' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Магазин' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'М4' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Мережа' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Мережа Б' }));
  expect(screen.queryByRole('radio', { name: 'М4' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Магазин' }));
  expect(screen.getByRole('radio', { name: 'Усі магазини', checked: true })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio', { name: 'Магазин Б' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Скасувати' }));
  expect(screen.getByTestId('history-filter-summary')).toHaveTextContent('Мережа А · Покупки · Усі магазини');
  expect(useLoyaltyUiStore.getState().selectedTenantId).toBe('network');
  await fireEvent.press(screen.getByRole('button', { name: 'Налаштування історії покупок' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Мережа' }));
  expect(screen.getByRole('radio', { name: 'Мережа А', checked: true })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Закрити налаштування історії поза панеллю' }));
  expect(screen.queryByText('Налаштування історії')).toBeNull();
});

test('applies another network without carrying a store from the previous network', async () => {
  const screen = await render(<HistoryScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Налаштування історії покупок' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Магазин' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'М4' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Мережа' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Мережа Б' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Застосувати' }));
  expect(jest.mocked(useConsumerPurchases).mock.calls.at(-1)).toEqual(['network-b', null, 1]);
  expect(screen.getByTestId('history-filter-summary')).toHaveTextContent('Мережа Б · Покупки · Усі магазини');
});
