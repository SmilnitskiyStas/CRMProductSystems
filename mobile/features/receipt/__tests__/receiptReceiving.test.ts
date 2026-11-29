import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiClient } from '@/lib/api-client';
import { confirmReceipt } from '../api/receiptApi';
import { readPendingReceiving, receiveReviewedReceipt } from '../api/receiptReceiving';
import type { Receipt } from '../types';

let mockEpoch = 1;
let mockSession = { workspaceAccessToken: 'synthetic', user: { id: 'operator', tenantId: 'tenant' } };
jest.mock('@/features/auth/session', () => ({ getSessionEpoch: () => mockEpoch }));
jest.mock('@/features/auth/store', () => ({ useAuthStore: { getState: () => mockSession } }));
jest.mock('@/lib/api-client', () => ({ apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, workspaceRequestConfig: () => ({}) }));
const who = { tenantId: 'tenant', userId: 'operator', locationId: 'location', expectedFingerprint: 'a'.repeat(64) };
const context = { receiptId: 'receipt', locationId: 'location', fingerprint: who.expectedFingerprint, fenced: true, configured: true, canReceive: true };
const result = { id: 'receipt', destinationStoreId: 'location', status: 'received', erpPostingId: 'posting', erpDocumentId: 'document' } as Receipt;
const legacy = jest.fn();
const get = jest.mocked(apiClient.get), post = jest.mocked(apiClient.post), put = jest.mocked(apiClient.put);
const receive = () => receiveReviewedReceipt('receipt', who, legacy);
const rejection = (status: number) => ({ response: { status } });

beforeEach(async () => {
  jest.clearAllMocks(); get.mockReset(); post.mockReset(); put.mockReset(); legacy.mockReset();
  await AsyncStorage.clear(); mockEpoch = 1;
  mockSession = { workspaceAccessToken: 'synthetic', user: { id: 'operator', tenantId: 'tenant' } };
  get.mockResolvedValue({ data: context }); post.mockResolvedValue({ data: result });
});

test('persists the reviewed command before POST and clears only after matching receipt proof', async () => {
  post.mockImplementation(async () => {
    expect(await readPendingReceiving('receipt', who)).toEqual({ fingerprint: who.expectedFingerprint, locationId: 'location' });
    return { data: result };
  });
  await expect(receive()).resolves.toEqual(result);
  expect(post).toHaveBeenCalledWith('/erp/receipts/receipt/receive', { expectedFingerprint: who.expectedFingerprint }, expect.any(Object));
  expect(await readPendingReceiving('receipt', who)).toBeNull(); expect(legacy).not.toHaveBeenCalled();
});
test('restart/retry uses the original fingerprint even after the server receipt changed to received', async () => {
  post.mockRejectedValueOnce(new Error('timeout'));
  await expect(receive()).rejects.toThrow('timeout');
  get.mockResolvedValue({ data: { ...context, fingerprint: 'b'.repeat(64) } });
  await receiveReviewedReceipt('receipt', { ...who, expectedFingerprint: 'b'.repeat(64) }, legacy);
  expect(post.mock.calls[1][1]).toEqual({ expectedFingerprint: who.expectedFingerprint });
});
test('a later 409 preserves an earlier uncertain request', async () => {
  post.mockRejectedValueOnce(new Error('timeout')); await expect(receive()).rejects.toThrow();
  post.mockRejectedValueOnce(rejection(409)); await expect(receive()).rejects.toEqual(rejection(409));
  expect(await readPendingReceiving('receipt', who)).not.toBeNull();
});
test.each([400, 403, 404, 409])('first definite %s permits explicit fresh review', async (status) => {
  post.mockRejectedValueOnce(rejection(status)); await expect(receive()).rejects.toEqual(rejection(status));
  expect(await readPendingReceiving('receipt', who)).toBeNull();
});
test('preview failure never calls the legacy endpoint', async () => {
  get.mockRejectedValue(rejection(404)); await expect(receive()).rejects.toEqual(rejection(404));
  expect(legacy).not.toHaveBeenCalled(); expect(post).not.toHaveBeenCalled();
});
test('legacy is selected only by explicit unfenced and unconfigured scope', async () => {
  get.mockResolvedValue({ data: { ...context, fenced: false, configured: false, canReceive: false } });
  legacy.mockResolvedValue(result); await receive(); expect(legacy).toHaveBeenCalledTimes(1); expect(post).not.toHaveBeenCalled();
});
test('paused scope with an earlier uncertain intent never falls back or erases it', async () => {
  post.mockRejectedValueOnce(new Error('timeout')); await expect(receive()).rejects.toThrow();
  get.mockResolvedValue({ data: { ...context, fenced: false, configured: false, canReceive: false } });
  await expect(receive()).rejects.toThrow('disabled'); expect(legacy).not.toHaveBeenCalled();
  expect(await readPendingReceiving('receipt', who)).not.toBeNull();
});
test('malformed persisted intent blocks sending and is retained', async () => {
  await AsyncStorage.setItem('erp_receipt_receiving_v1:tenant:operator:receipt', '{broken');
  await expect(receive()).rejects.toThrow('storage'); expect(get).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('erp_receipt_receiving_v1:tenant:operator:receipt')).toBe('{broken');
});
test('storage failure prevents POST', async () => {
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('disk'));
  await expect(receive()).rejects.toThrow('storage'); expect(post).not.toHaveBeenCalled();
});
test('session change during preview prevents POST', async () => {
  get.mockImplementationOnce(async () => { mockEpoch++; return { data: context }; });
  await expect(receive()).rejects.toThrow('session'); expect(post).not.toHaveBeenCalled();
});
test('session change during POST preserves the old owner intent', async () => {
  post.mockImplementationOnce(async () => { mockSession.user = { id: 'other', tenantId: 'other-tenant' }; return { data: result }; });
  await expect(receive()).rejects.toThrow('session');
  expect(await readPendingReceiving('receipt', who)).not.toBeNull();
  expect(await readPendingReceiving('receipt', { tenantId: 'other-tenant', userId: 'other' })).toBeNull();
});
test('simultaneous sends are rejected before a second preview or POST', async () => {
  let finish!: (value: { data: Receipt }) => void;
  post.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const first = receive();
  await expect(receive()).rejects.toThrow('busy');
  for (let turn = 0; !finish && turn < 100; turn++) await Promise.resolve();
  expect(finish).toBeDefined();
  finish({ data: result }); await first; expect(post).toHaveBeenCalledTimes(1);
});
test.each([{ fingerprint: 'b'.repeat(64) }, { locationId: 'other' }])('changed reviewed source/scope blocks POST: %j', async (change) => {
  get.mockResolvedValue({ data: { ...context, ...change } });
  await expect(receive()).rejects.toThrow('conflict'); expect(post).not.toHaveBeenCalled();
});
test('an incomplete success response leaves the request recoverable', async () => {
  post.mockResolvedValue({ data: { ...result, erpPostingId: undefined } });
  await expect(receive()).rejects.toThrow('unconfirmed'); expect(await readPendingReceiving('receipt', who)).not.toBeNull();
});
test('old offline confirmation without reviewed source is held on the new server', async () => {
  get.mockResolvedValue({ data: { receivingFingerprint: who.expectedFingerprint } });
  await expect(confirmReceipt('receipt', 'old-operation')).rejects.toThrow('review');
  expect(put).not.toHaveBeenCalled(); expect(post).not.toHaveBeenCalled();
});
test('old server DTO still supports legacy confirmation', async () => {
  get.mockResolvedValue({ data: { id: 'receipt' } }); put.mockResolvedValue({ data: result });
  await confirmReceipt('receipt', 'old-operation');
  expect(put).toHaveBeenCalledWith('/receipts/receipt/receive', undefined, { headers: { 'Idempotency-Key': 'old-operation' } });
});
test('pending intent is retained when a later DTO has no fingerprint', async () => {
  post.mockRejectedValueOnce(new Error('timeout')); await expect(receive()).rejects.toThrow();
  await receiveReviewedReceipt('receipt', { ...who, expectedFingerprint: undefined }, legacy);
  expect(post.mock.calls[1][1]).toEqual({ expectedFingerprint: who.expectedFingerprint }); expect(legacy).not.toHaveBeenCalled();
});
