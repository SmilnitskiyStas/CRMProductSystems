import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getReceipts, getReceipt, confirmReceipt, processItem } from '../api/receiptApi';
import type { ReceivingConfirmation } from '../api/receiptReceiving';

export function useReceipts(locationId?: string) {
  return useQuery({
    queryKey: ['receipts', locationId],
    queryFn: () => getReceipts(locationId),
  });
}

export function useReceipt(id: string) {
  return useQuery({
    queryKey: ['receipts', id],
    queryFn: () => getReceipt(id),
    enabled: !!id,
  });
}

export function useConfirmReceipt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirmation }: { id: string; confirmation: ReceivingConfirmation }) => confirmReceipt(id, undefined, confirmation),
    onSuccess: async () => {
      await Promise.all(['receipts', 'stock', 'dashboard', 'stock-history'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
    },
  });
}

export function useProcessItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ receiptId, itemId, quantityReceived }: {
      receiptId: string; itemId: string; quantityReceived: number;
    }) => processItem(receiptId, itemId, quantityReceived),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['receipts'] }),
  });
}
