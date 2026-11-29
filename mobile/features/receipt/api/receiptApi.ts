import { apiClient, workspaceRequestConfig } from '@/lib/api-client';
import type { Receipt } from '../types';
import { ReceivingError, receiveReviewedReceipt, type ReceivingConfirmation } from './receiptReceiving';

export async function getReceipts(locationId?: string): Promise<Receipt[]> {
  const { data } = await apiClient.get<{ items: Receipt[] }>('/receipts', {
    params: { store_id: locationId },
  });
  return Array.isArray(data.items) ? data.items : [];
}

export async function getReceipt(id: string): Promise<Receipt> {
  const { data } = await apiClient.get<Receipt>(`/receipts/${id}`);
  return data;
}

export async function confirmReceipt(id: string, idempotencyKey?: string, confirmation?: ReceivingConfirmation): Promise<Receipt> {
  const legacy = async () => {
    const { data } = await apiClient.put<Receipt>(`/receipts/${id}/receive`, undefined, {
      ...(confirmation ? workspaceRequestConfig(confirmation) : {}),
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    });
    return data;
  };
  if (confirmation) return receiveReviewedReceipt(id, confirmation, legacy);
  // Old offline confirmations carry no reviewed snapshot: never silently upgrade them to an ERP command.
  const current = await getReceipt(id);
  if (current.receivingFingerprint) throw new ReceivingError('review');
  return legacy();
}

export type ReceiptLineUpdate = { itemId: string; quantityReceived: number; expiryDate: string; batchNumber: string | null; discrepancyNotes: string | null };
export async function updateReceiptLine(receiptId: string, item: ReceiptLineUpdate, owner: { tenantId: string; userId: string }): Promise<Receipt> {
  const { data } = await apiClient.put<Receipt>(`/receipts/${receiptId}/items`, { items: [item] }, workspaceRequestConfig(owner));
  return data;
}

/** Quick-accept a line: received = ordered. */
export async function processItem(
  receiptId: string,
  itemId: string,
  quantityReceived: number,
  idempotencyKey?: string,
): Promise<Receipt> {
  const { data } = await apiClient.put<Receipt>(`/receipts/${receiptId}/items`, {
    items: [{ itemId, quantityReceived }],
  }, { headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined });
  return data;
}
