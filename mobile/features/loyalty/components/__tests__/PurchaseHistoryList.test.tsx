import { fireEvent, render } from '@testing-library/react-native';
import { PurchaseHistoryList } from '../PurchaseHistoryList';
import { useConsumerPurchases } from '../../hooks/useLoyalty';
import { ConsumerReceiptModal } from '../ConsumerReceiptModal';

jest.mock('../ConsumerReceiptModal', () => ({ ConsumerReceiptModal: jest.fn(() => null) }));

jest.mock('../../hooks/useLoyalty', () => ({
  useAvailableNetworks: () => ({ data: [{ tenantId: 'network', stores: [
    { storeId: 'store', storeName: 'М4' }, { storeId: 'other', storeName: 'М3' },
  ] }] }),
  useConsumerPurchases: jest.fn(),
}));
const mockPurchases = jest.mocked(useConsumerPurchases);
const purchase = { id: 'purchase', storeId: 'store', storeName: 'М4', storeAddress: 'Адреса магазину',
  receiptNumber: 'TEST-1', createdAt: '2026-10-20T12:00:00Z', amountPaid: 827.75,
  bonusesAccrued: 16.56, bonusesRedeemed: 15, canReview: true };
const mockRefetch = jest.fn();
function result(overrides: Record<string, unknown> = {}) {
  mockPurchases.mockReturnValue({ data: { items: [purchase], totalPages: 2 }, isLoading: false,
    isError: false, isFetching: false, refetch: mockRefetch, ...overrides } as unknown as ReturnType<typeof useConsumerPurchases>);
}
beforeEach(() => { result(); });

test('shows one receipt with its store, paid amount and both bonus movements', async () => {
  const screen = await render(<PurchaseHistoryList tenantId="network" />);
  expect(screen.getAllByTestId('purchase-purchase')).toHaveLength(1);
  expect(screen.queryByText('Адреса магазину')).toBeNull();
  expect(screen.queryByText('Чек №TEST-1')).toBeNull();
  expect(screen.getByText(/827[,.]75/)).toBeOnTheScreen();
  expect(screen.getByText(/\+16[,.]56/)).toBeOnTheScreen();
  expect(screen.getByText(/−15[,.]00/)).toBeOnTheScreen();
  expect(screen.queryByText('Переглянути чек')).toBeNull();
  expect(screen.queryByText('Залишити відгук про покупку')).toBeNull();
});

test('filters by store and resets pagination when another store is selected', async () => {
  const screen = await render(<PurchaseHistoryList tenantId="network" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Далі' }));
  expect(mockPurchases).toHaveBeenLastCalledWith('network', null, 2);
  await screen.rerender(<PurchaseHistoryList key="other" tenantId="network" storeId="other" />);
  expect(mockPurchases).toHaveBeenLastCalledWith('network', 'other', 1);
});

test('opens the exact receipt from a purchase card', async () => {
  const screen = await render(<PurchaseHistoryList tenantId="network" />);
  await fireEvent.press(screen.getByTestId('purchase-purchase'));
  expect(jest.mocked(ConsumerReceiptModal).mock.calls.at(-1)?.[0]).toMatchObject({ tenantId: 'network', purchaseId: 'purchase', canReview: true });
});

test('does not label a request error as an empty history and allows retry', async () => {
  result({ isError: true, data: undefined });
  const screen = await render(<PurchaseHistoryList tenantId="network" />);
  expect(screen.getByText('Не вдалося завантажити покупки')).toBeOnTheScreen();
  expect(screen.queryByText('У цій мережі ще немає покупок')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Повторити' }));
  expect(mockRefetch).toHaveBeenCalled();
});

test('shows empty history for a store and keeps review actions out of the list', async () => {
  const screen = await render(<PurchaseHistoryList tenantId="network" />);
  expect(screen.queryByRole('button', { name: /Залишити відгук/ })).toBeNull();
  result({ data: { items: [], totalPages: 0 } });
  await screen.rerender(<PurchaseHistoryList key="other" tenantId="network" storeId="other" />);
  expect(screen.getByText('У цьому магазині ще немає покупок')).toBeOnTheScreen();
});
