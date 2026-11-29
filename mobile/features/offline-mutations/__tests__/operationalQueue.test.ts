import AsyncStorage from '@react-native-async-storage/async-storage';
import { createTransfer } from '@/features/transfers/api/transferApi';
import { processItem, confirmReceipt } from '@/features/receipt/api/receiptApi';
import { enqueueOperationalMutation, listOperationalMutations, reconcileReceiptOperations, resetOperationalQueueForTests, syncOperationalMutations } from '../operationalQueue';

jest.mock('@/features/transfers/api/transferApi', () => ({ createTransfer: jest.fn() }));
jest.mock('@/features/production/api', () => ({ createProductionOrder: jest.fn() }));
jest.mock('@/features/receipt/api/receiptApi', () => ({ processItem: jest.fn(), confirmReceipt: jest.fn() }));
jest.mock('@/features/marketplace-orders/api/marketplaceOrdersApi', () => ({
  updateMarketplaceReceiptItem: jest.fn(), finalizeMarketplaceReceipt: jest.fn(),
}));

const owner = { tenantId: 'tenant-1', userId: 'user-1' };

beforeEach(async () => {
  resetOperationalQueueForTests();
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

test('syncs a transfer once and removes the confirmed local operation', async () => {
  const item = await enqueueOperationalMutation(owner, { kind: 'transfer.create', payload: {
    fromLocationId: 'a', toLocationId: 'b', items: [{ productStockId: 'stock-1', quantity: 2 }],
  } });
  jest.mocked(createTransfer).mockResolvedValue({} as never);

  await syncOperationalMutations(owner);
  await syncOperationalMutations(owner);

  expect(createTransfer).toHaveBeenCalledTimes(1);
  expect(createTransfer).toHaveBeenCalledWith(item.mutation.payload, item.operationId);
  expect(await listOperationalMutations(owner)).toEqual([]);
});

test('preserves receipt item-before-confirm ordering', async () => {
  await enqueueOperationalMutation(owner, { kind: 'receipt.item', payload: {
    receiptId: 'receipt-1', itemId: 'item-1', quantityReceived: 4,
  } });
  await enqueueOperationalMutation(owner, { kind: 'receipt.confirm', payload: { receiptId: 'receipt-1' } });
  jest.mocked(processItem).mockResolvedValue({} as never);
  jest.mocked(confirmReceipt).mockResolvedValue({} as never);

  await syncOperationalMutations(owner);

  expect(jest.mocked(processItem).mock.invocationCallOrder[0])
    .toBeLessThan(jest.mocked(confirmReceipt).mock.invocationCallOrder[0]);
});

test('never automatically retries an operation with an uncertain result', async () => {
  await enqueueOperationalMutation(owner, { kind: 'transfer.create', payload: {
    fromLocationId: 'a', toLocationId: 'b', items: [{ productStockId: 'stock-1', quantity: 1 }],
  } });
  jest.mocked(createTransfer).mockRejectedValue(new Error('network'));

  await syncOperationalMutations(owner);
  await syncOperationalMutations(owner);

  expect(createTransfer).toHaveBeenCalledTimes(1);
  expect(await listOperationalMutations(owner)).toEqual([expect.objectContaining({ status: 'uncertain' })]);
});

test('explicit receipt reconciliation preserves local audit and never resends old requests', async () => {
  const old = await enqueueOperationalMutation(owner, { kind: 'receipt.confirm', payload: { receiptId: 'receipt-1' } });
  await reconcileReceiptOperations(owner, 'receipt-1', [old.operationId], 'a'.repeat(64), () => true);
  expect(await syncOperationalMutations(owner)).toEqual({ synced: 0, remaining: 0 });
  expect(confirmReceipt).not.toHaveBeenCalled();
  expect(await listOperationalMutations(owner)).toEqual([expect.objectContaining({
    operationId: old.operationId, mutation: old.mutation, status: 'reconciled',
    reconciliation: expect.objectContaining({ receiptFingerprint: 'a'.repeat(64) }),
  })]);
});
test('receipt review cannot acknowledge another receipt or a changed session', async () => {
  const old = await enqueueOperationalMutation(owner, { kind: 'receipt.confirm', payload: { receiptId: 'receipt-1' } });
  await expect(reconcileReceiptOperations(owner, 'other', [old.operationId], 'a'.repeat(64), () => true)).rejects.toThrow();
  await expect(reconcileReceiptOperations(owner, 'receipt-1', [old.operationId], 'a'.repeat(64), () => false)).rejects.toThrow();
  expect((await listOperationalMutations(owner))[0].status).toBe('queued');
});
test('reconciliation only covers the explicitly reviewed operations', async () => {
  const old = await enqueueOperationalMutation(owner, { kind: 'receipt.confirm', payload: { receiptId: 'receipt-1' } });
  const newer = await enqueueOperationalMutation(owner, { kind: 'receipt.item', payload: { receiptId: 'receipt-1', itemId: 'i', quantityReceived: 2 } });
  await reconcileReceiptOperations(owner, 'receipt-1', [old.operationId], 'a'.repeat(64), () => true);
  expect((await listOperationalMutations(owner)).find((item) => item.operationId === newer.operationId)?.status).toBe('queued');
});
test('an unreadable queue is preserved and cannot be replaced by a new operation', async () => {
  const key = 'offline_operational_queue_v1:tenant-1:user-1';
  await AsyncStorage.setItem(key, '{broken');
  await expect(enqueueOperationalMutation(owner, { kind: 'receipt.confirm', payload: { receiptId: 'receipt-1' } })).rejects.toThrow();
  expect(await AsyncStorage.getItem(key)).toBe('{broken');
});
