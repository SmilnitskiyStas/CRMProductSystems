import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiClient, workspaceRequestConfig } from '@/lib/api-client';
import { getSessionEpoch } from '@/features/auth/session';
import { useAuthStore } from '@/features/auth/store';
import type { Receipt } from '../types';

export type ReceivingOwner = { tenantId: string; userId: string };
export type ReceivingConfirmation = ReceivingOwner & { locationId: string; expectedFingerprint?: string | null };
export type PendingReceiving = { fingerprint: string; locationId: string };
type Context = { receiptId: string; locationId: string; fingerprint: string; configured: boolean; fenced: boolean; canReceive: boolean };
const keyFor = (id: string, owner: ReceivingOwner) =>
  `erp_receipt_receiving_v1:${encodeURIComponent(owner.tenantId)}:${encodeURIComponent(owner.userId)}:${encodeURIComponent(id)}`;
const locks = new Set<string>();
const validHash = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export class ReceivingError extends Error {
  constructor(public readonly code: 'storage' | 'session' | 'busy' | 'conflict' | 'disabled' | 'review' | 'unconfirmed') {
    super(`receipt_receiving_${code}`);
  }
}

export async function readPendingReceiving(id: string, owner: ReceivingOwner): Promise<PendingReceiving | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(id, owner));
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('fingerprint' in value) || !validHash(value.fingerprint)
        || !('locationId' in value) || typeof value.locationId !== 'string' || !value.locationId) throw new Error('Invalid intent');
    return { fingerprint: value.fingerprint, locationId: value.locationId };
  } catch { throw new ReceivingError('storage'); }
}

/** No background send: only an explicitly reviewed receipt, with durable replay after an unknown result. */
export async function receiveReviewedReceipt(id: string, who: ReceivingConfirmation, legacy: () => Promise<Receipt>): Promise<Receipt> {
  const key = keyFor(id, who);
  if (locks.has(key)) throw new ReceivingError('busy');
  locks.add(key);
  const epoch = getSessionEpoch();
  const checkSession = () => {
    const state = useAuthStore.getState();
    if (epoch !== getSessionEpoch() || !state.workspaceAccessToken || state.user?.id !== who.userId
        || state.user.tenantId !== who.tenantId) throw new ReceivingError('session');
  };
  try {
    checkSession();
    const saved = await readPendingReceiving(id, who);
    checkSession();
    if (saved && saved.locationId !== who.locationId) throw new ReceivingError('conflict');
    if (!saved && !who.expectedFingerprint) return await legacy(); // Old server DTO; DB fence remains authoritative.
    const config = workspaceRequestConfig(who, epoch);
    const { data: context } = await apiClient.get<Context>(`/erp/receipts/${id}/receiving`, config);
    checkSession();
    if (context.receiptId !== id || context.locationId !== who.locationId) throw new ReceivingError('conflict');
    if (!saved && context.fenced === false && context.configured === false) return await legacy();
    if (context.canReceive !== true || context.fenced !== true || context.configured !== true) throw new ReceivingError('disabled');
    const fingerprint = saved?.fingerprint ?? who.expectedFingerprint;
    if (!validHash(fingerprint) || !saved && context.fingerprint !== fingerprint) throw new ReceivingError('conflict');
    try { await AsyncStorage.setItem(key, JSON.stringify({ fingerprint, locationId: who.locationId })); }
    catch { throw new ReceivingError('storage'); }
    checkSession();
    try {
      const { data } = await apiClient.post<Receipt>(`/erp/receipts/${id}/receive`, Object.freeze({ expectedFingerprint: fingerprint }), config);
      checkSession();
      if (data.id !== id || data.destinationStoreId !== who.locationId || data.status !== 'received' || !data.erpDocumentId || !data.erpPostingId)
        throw new ReceivingError('unconfirmed');
      try { await AsyncStorage.removeItem(key); } catch { /* A retained intent safely replays the same posting. */ }
      return data;
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (!saved && status && [400, 403, 404, 409].includes(status)) {
        // Never discard an earlier uncertain attempt on a later definite rejection.
        try { await AsyncStorage.removeItem(key); } catch { /* Keep the original confirmation. */ }
      }
      throw error;
    }
  } finally { locks.delete(key); }
}

export function receivingMessage(error: unknown): string {
  const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
  if (error instanceof ReceivingError) {
    if (error.code === 'storage') return 'Не вдалося відновити або зберегти підтвердження. Приймання заблоковано; повторіть перевірку.';
    if (error.code === 'session') return 'Сесію змінено. Відкрийте накладну в потрібному робочому обліковому записі.';
    if (error.code === 'disabled') return 'Приймання для цієї локації зараз недоступне.';
    if (error.code === 'conflict' || error.code === 'review') return 'Накладна змінилася або потребує перегляду. Оновіть її та перевірте дані перед підтвердженням.';
  }
  if (code === 'receipt_posting_conflict') return 'Накладна змінилася. Оновіть її та перевірте кількості, партії й строки.';
  if (code === 'inventory_posting_disabled') return 'Приймання для цієї локації зараз недоступне.';
  if ((error as Error)?.message === 'MFA_CONFIRMATION_CANCELLED') return 'Підтвердження MFA скасовано. Для продовження повторіть той самий запит.';
  return 'Результат не підтверджено. Перевірте з’єднання та повторіть збережений запит; нове приймання не створюйте.';
}
