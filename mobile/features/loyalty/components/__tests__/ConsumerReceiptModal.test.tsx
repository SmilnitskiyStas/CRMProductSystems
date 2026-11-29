import { fireEvent, render } from '@testing-library/react-native';
import { ConsumerReceiptModal, ReceiptContent } from '../ConsumerReceiptModal';
import { useConsumerReceipt } from '../../hooks/useLoyalty';
import type { ConsumerReceipt } from '../../types';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual<typeof import('react-native')>('react-native').View }));
jest.mock('../../hooks/useLoyalty', () => ({ useConsumerReceipt: jest.fn() }));
jest.mock('../ReceiptReviewSection', () => ({ ReceiptReviewSection: ({ purchaseId }: { purchaseId: string }) => {
  const Text = jest.requireActual<typeof import('react-native')>('react-native').Text;
  return <Text testID="receipt-review">Коментар до {purchaseId}</Text>;
} }));
const receipt: ConsumerReceipt = {
  id: 'purchase', storeName: 'М4', storeAddress: 'Адреса', receiptNumber: 'TEST-1', createdAt: '2026-10-20T12:00:00Z',
  items: [{ id: 'coffee', productName: 'Кава', unit: 'шт', quantity: 2, unitPrice: 120, unitDiscount: 20,
    unitPriceAfterDiscount: 100, discountTotal: 40, lineTotal: 200, promotionLabel: 'Акція' }],
  totalBeforeDiscount: 240, discountTotal: 40, totalAfterDiscount: 200, amountPaid: 190,
  bonusesAccrued: 3.80, bonusesRedeemed: 500, bonusPaymentAmount: 10,
};

test('shows products, quantities, saved prices, discounts and totals separately from bonuses', async () => {
  const screen = await render(<ReceiptContent receipt={receipt} />);
  for (const label of ['Кава', 'Акція', 'Сума без знижок', 'Знижка на товари', 'Разом за товари', 'Оплачено бонусами', 'Оплачено грошима']) {
    expect(screen.getByText(label)).toBeOnTheScreen();
  }
  expect(screen.getByText(/2 шт × 100[,.]00/)).toBeOnTheScreen();
  expect(screen.getByText(/Знижка на позицію: −40[,.]00/)).toBeOnTheScreen();
  expect(screen.getByText(/190[,.]00 ₴/)).toBeOnTheScreen();
});

test('does not invent products, zero totals or an absence of discounts for legacy receipts', async () => {
  const screen = await render(<ReceiptContent receipt={{ ...receipt, items: [], totalBeforeDiscount: null,
    discountTotal: null, totalAfterDiscount: null, bonusPaymentAmount: null }} />);
  expect(screen.getByText(/Товарні позиції для цього чека не збережені/)).toBeOnTheScreen();
  expect(screen.queryByText('Знижки не застосовувалися')).toBeNull();
  expect(screen.queryByText('Сума без знижок')).toBeNull();
  expect(screen.queryByText('Кава')).toBeNull();
});

test('allows closing a missing receipt and retrying without showing another receipt', async () => {
  const onClose = jest.fn();
  const refetch = jest.fn();
  jest.mocked(useConsumerReceipt).mockReturnValue({ data: undefined, isError: true, isLoading: false,
    error: { response: { status: 404 } }, refetch } as unknown as ReturnType<typeof useConsumerReceipt>);
  const screen = await render(<ConsumerReceiptModal tenantId="network" purchaseId="purchase" onClose={onClose} />);
  expect(useConsumerReceipt).toHaveBeenCalledWith('network', 'purchase');
  expect(screen.getByText('Чек недоступний або не належить вашому акаунту')).toBeOnTheScreen();
  expect(screen.queryByText('Кава')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Повторити' }));
  expect(refetch).toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Назад до покупок' }));
  expect(onClose).toHaveBeenCalled();
});

test('places the comment section inside the loaded receipt', async () => {
  jest.mocked(useConsumerReceipt).mockReturnValue({ data: receipt, isLoading: false, isError: false,
    error: null } as unknown as ReturnType<typeof useConsumerReceipt>);
  const screen = await render(<ConsumerReceiptModal tenantId="network" purchaseId="purchase" canReview onClose={jest.fn()} />);
  expect(screen.getByText('Кава')).toBeOnTheScreen();
  expect(screen.getByTestId('receipt-review')).toHaveTextContent('Коментар до purchase');
});
