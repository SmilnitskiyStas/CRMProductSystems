import { fireEvent, render } from '@testing-library/react-native';
import { ReceiptReviewSection } from '../ReceiptReviewSection';
import { useCreatePurchaseReview, useMyReviews } from '@/features/purchase-reviews/hooks';

jest.mock('@/features/purchase-reviews/hooks', () => ({ useCreatePurchaseReview: jest.fn(), useMyReviews: jest.fn() }));
const mutate = jest.fn();
const saved = { id: 'review', tenantId: 'network', posTransactionId: 'receipt', rating: 4,
  comment: 'Все добре', replyText: null };
beforeEach(() => {
  jest.mocked(useMyReviews).mockReturnValue({ data: { items: [] }, isLoading: false, isError: false } as unknown as ReturnType<typeof useMyReviews>);
  jest.mocked(useCreatePurchaseReview).mockReturnValue({ mutate, isPending: false } as unknown as ReturnType<typeof useCreatePurchaseReview>);
});

test('writes a comment and rating for the exact receipt inside its details', async () => {
  mutate.mockImplementation((request, handlers) => handlers.onSuccess({ ...saved, ...request }));
  const screen = await render(<ReceiptReviewSection tenantId="network" purchaseId="receipt" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Оцінка 4 з 5' }));
  await fireEvent.changeText(screen.getByLabelText('Коментар до чека'), '  Все добре  ');
  await fireEvent.press(screen.getByRole('button', { name: 'Надіслати відгук' }));
  expect(mutate).toHaveBeenCalledWith({ tenantId: 'network', posTransactionId: 'receipt', rating: 4, comment: 'Все добре' }, expect.any(Object));
  expect(screen.getByText('Відгук надіслано · 4/5')).toBeOnTheScreen();
  expect(screen.getByText('Все добре')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Надіслати відгук' })).toBeNull();
});

test('displays an existing comment instead of creating a duplicate', async () => {
  jest.mocked(useMyReviews).mockReturnValue({ data: { items: [saved] }, isLoading: false, isError: false } as unknown as ReturnType<typeof useMyReviews>);
  const screen = await render(<ReceiptReviewSection tenantId="network" purchaseId="receipt" />);
  expect(screen.getByText('Все добре')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Коментар до чека')).toBeNull();
});

test('retains the comment after submission fails', async () => {
  mutate.mockImplementation((request, handlers) => handlers.onError(new Error('offline')));
  const screen = await render(<ReceiptReviewSection tenantId="network" purchaseId="receipt" />);
  await fireEvent.changeText(screen.getByLabelText('Коментар до чека'), 'Не загубити');
  await fireEvent.press(screen.getByRole('button', { name: 'Надіслати відгук' }));
  expect(screen.getByDisplayValue('Не загубити')).toBeOnTheScreen();
  expect(screen.getByText('Не вдалося надіслати відгук. Спробуйте ще раз.')).toBeOnTheScreen();
});

test('does not submit before existing reviews can be checked', async () => {
  const refetch = jest.fn();
  jest.mocked(useMyReviews).mockReturnValue({ data: undefined, isLoading: false, isError: true,
    refetch } as unknown as ReturnType<typeof useMyReviews>);
  const screen = await render(<ReceiptReviewSection tenantId="network" purchaseId="receipt" />);
  expect(screen.queryByLabelText('Коментар до чека')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Надіслати відгук' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Повторити' }));
  expect(refetch).toHaveBeenCalled();
});
