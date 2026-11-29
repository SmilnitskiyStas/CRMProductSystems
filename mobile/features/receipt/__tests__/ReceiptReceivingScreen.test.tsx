import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';
import { ReceiptReceivingScreen } from '../components/ReceiptReceivingScreen';
import { confirmReceipt, getReceipt, updateReceiptLine } from '../api/receiptApi';
import { readPendingReceiving } from '../api/receiptReceiving';
import { listOperationalMutations, reconcileReceiptOperations } from '@/features/offline-mutations/operationalQueue';
import { queryClient } from '@/lib/query-client';
import { Alert } from 'react-native';
import type { Receipt } from '../types';

const owner = { tenantId: 'tenant', userId: 'operator' };
const hash = 'a'.repeat(64);
let mockReceipt: Receipt;
let mockUser = { id: owner.userId, tenantId: owner.tenantId, role: 'storekeeper', permissions: {} };
jest.mock('../hooks/useReceipts', () => ({ useReceipt: () => ({ data: mockReceipt, isLoading: false }) }));
jest.mock('@/features/auth/store', () => ({ useAuthStore: { getState: () => ({ user: mockUser, workspaceAccessToken: 'synthetic' }) } }));
jest.mock('@/features/auth/session', () => ({ getSessionEpoch: () => 1 }));
jest.mock('../api/receiptApi', () => ({ confirmReceipt: jest.fn(), getReceipt: jest.fn(), updateReceiptLine: jest.fn() }));
jest.mock('../api/receiptReceiving', () => ({ ...jest.requireActual('../api/receiptReceiving'), readPendingReceiving: jest.fn() }));
jest.mock('@/features/offline-mutations/operationalQueue', () => ({ listOperationalMutations: jest.fn(), reconcileReceiptOperations: jest.fn() }));
jest.mock('@/lib/query-client', () => ({ queryClient: { setQueryData: jest.fn(), invalidateQueries: jest.fn() } }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: owner.userId, tenantId: owner.tenantId, role: 'storekeeper', permissions: {} };
  mockReceipt = { id: 'receipt', supplierName: 'Постачальник', destinationStoreId: 'location', destinationStoreName: 'Склад', status: 'ordered', receivingFingerprint: hash,
    items: [{ id: 'line', productId: 'item', productName: 'Молоко', quantityOrdered: 3, quantityReceived: 3, expiryDate: '2026-12-01', isProcessed: true, unit: 'л', pricePurchase: 20 }] } as Receipt;
  jest.mocked(readPendingReceiving).mockResolvedValue(null);
  jest.mocked(listOperationalMutations).mockResolvedValue([]);
  jest.mocked(getReceipt).mockImplementation(async () => mockReceipt);
  jest.mocked(queryClient.setQueryData).mockImplementation((_key, value) => { mockReceipt = value as Receipt; return undefined; });
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: true, isInternetReachable: true } as never);
  jest.mocked(confirmReceipt).mockImplementation(async () => ({ ...mockReceipt, status: 'received', erpDocumentId: 'document', erpPostingId: 'posting' }));
});
const open = async () => {
  const screen = await render(<ReceiptReceivingScreen id="receipt" owner={owner} />);
  await waitFor(() => expect(readPendingReceiving).toHaveBeenCalled());
  return screen;
};

test('receives an ordered receipt and shows the committed proof', async () => {
  const screen = await open();
  await fireEvent.press(screen.getByText('Підтвердити приймання'));
  expect(confirmReceipt).toHaveBeenCalledWith('receipt', undefined, { ...owner, locationId: 'location', expectedFingerprint: hash });
  expect(screen.getByText('Проведення: posting')).toBeOnTheScreen();
});
test('saves exact quantity/expiry and confirms the returned fingerprint', async () => {
  const screen = await open();
  await fireEvent.press(screen.getByText('Молоко'));
  await fireEvent.changeText(screen.getByLabelText('Отримана кількість'), '2,25');
  jest.mocked(updateReceiptLine).mockResolvedValue({ ...mockReceipt, receivingFingerprint: 'b'.repeat(64) });
  await fireEvent.press(screen.getByText('Зберегти позицію'));
  expect(updateReceiptLine).toHaveBeenCalledWith('receipt', expect.objectContaining({ quantityReceived: 2.25, expiryDate: '2026-12-01' }), owner);
  await fireEvent.press(screen.getByText('Підтвердити приймання'));
  expect(confirmReceipt).toHaveBeenCalledWith('receipt', undefined, expect.objectContaining({ expectedFingerprint: 'b'.repeat(64) }));
});
test('invalid quantity does not save or confirm', async () => {
  const screen = await open(); await fireEvent.press(screen.getByText('Молоко'));
  await fireEvent.changeText(screen.getByLabelText('Отримана кількість'), '2.251');
  await fireEvent.press(screen.getByText('Зберегти позицію'));
  expect(updateReceiptLine).not.toHaveBeenCalled(); expect(confirmReceipt).not.toHaveBeenCalled();
});
test('restores an uncertain request even when the server already shows received', async () => {
  mockReceipt.status = 'received'; jest.mocked(readPendingReceiving).mockResolvedValue({ fingerprint: hash, locationId: 'location' });
  const screen = await open(); expect(screen.queryByLabelText('Отримана кількість')).toBeNull();
  await fireEvent.press(screen.getByText('Повторити збережений запит'));
  expect(confirmReceipt).toHaveBeenCalledTimes(1);
});
test('unknown outcome locks editing and offers the saved retry', async () => {
  jest.mocked(confirmReceipt).mockImplementation(async () => {
    jest.mocked(readPendingReceiving).mockResolvedValue({ fingerprint: hash, locationId: 'location' }); throw new Error('timeout');
  });
  const screen = await open(); await fireEvent.press(screen.getByText('Підтвердити приймання'));
  expect(screen.getByText('Повторити збережений запит')).toBeOnTheScreen();
  await fireEvent.press(screen.getByText('Молоко')); expect(screen.queryByLabelText('Отримана кількість')).toBeNull();
});
test('definite conflict requires a fresh explicit review before another confirmation', async () => {
  jest.mocked(confirmReceipt).mockRejectedValueOnce({ response: { status: 409, data: { code: 'receipt_posting_conflict' } } });
  const screen = await open(); await fireEvent.press(screen.getByText('Підтвердити приймання'));
  await fireEvent.press(screen.getByText('Підтвердити приймання')); expect(confirmReceipt).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByText('Оновити й переглянути'));
  await fireEvent.press(screen.getByText('Підтвердити приймання')); expect(confirmReceipt).toHaveBeenCalledTimes(2);
});
test('double press cannot dispatch a second confirmation', async () => {
  let finish!: (value: Receipt) => void;
  jest.mocked(confirmReceipt).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const screen = await open(); await fireEvent.press(screen.getByText('Підтвердити приймання'));
  await act(async () => { expect(confirmReceipt).toHaveBeenCalledTimes(1); finish({ ...mockReceipt, status: 'received' }); });
  expect(confirmReceipt).toHaveBeenCalledTimes(1);
});
test('offline confirmation makes no API call and never promises automatic receiving', async () => {
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: false } as never);
  const screen = await open(); await fireEvent.press(screen.getByText('Підтвердити приймання'));
  expect(confirmReceipt).not.toHaveBeenCalled(); expect(screen.getByText(/Приймання не надсилається автоматично/)).toBeOnTheScreen();
});
test('storage recovery failure blocks mutations', async () => {
  jest.mocked(readPendingReceiving).mockRejectedValue(new Error('disk'));
  const screen = await open(); await fireEvent.press(screen.getByText('Підтвердити приймання'));
  expect(confirmReceipt).not.toHaveBeenCalled();
});
test('an actor change prevents sending from the previous screen', async () => {
  const screen = await open(); mockUser = { ...mockUser, id: 'other' };
  await fireEvent.press(screen.getByText('Підтвердити приймання')); expect(confirmReceipt).not.toHaveBeenCalled();
});
test('old queued confirmation blocks new receiving until explicit fingerprint review', async () => {
  jest.mocked(listOperationalMutations).mockResolvedValue([{ operationId: 'old', status: 'failed', mutation: { kind: 'receipt.confirm', payload: { receiptId: 'receipt' } } }] as never);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation();
  const screen = await open(); await fireEvent.press(screen.getByText('Підтвердити приймання'));
  expect(confirmReceipt).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Звірити попередні операції'));
  const buttons = alert.mock.calls[0][2]!;
  await act(async () => { buttons.find((button) => button.text === 'Підтверджую звірку')!.onPress!(); });
  expect(reconcileReceiptOperations).toHaveBeenCalledWith(owner, 'receipt', ['old'], hash, expect.any(Function));
  alert.mockRestore();
});
