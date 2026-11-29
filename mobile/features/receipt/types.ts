// Aligned with backend ReceiptDto / ReceiptItemDto (api-contracts.md).
export type ReceiptStatus = 'draft' | 'ordered' | 'in_transit' | 'received' | 'cancelled';

export interface ReceiptItem {
  id: string;
  productId: string;
  productName: string;
  productBarcode: string | null;
  quantityOrdered: number;
  quantityReceived: number | null;
  pricePurchase: number | null;
  expiryDate: string | null;
  batchNumber: string | null;
  discrepancyNotes: string | null;
  isProcessed: boolean;
  unit?: string | null;
}

export interface Receipt {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  destinationStoreId: string;
  destinationStoreName: string;
  viaCentralStore: boolean;
  status: ReceiptStatus;
  expectedAt: string | null;
  receivedAt: string | null;
  notes: string | null;
  createdAt: string;
  items: ReceiptItem[];
  source?: string;
  takenByUserId?: string | null;
  receivingFingerprint?: string | null;
  erpDocumentId?: string | null;
  erpPostingId?: string | null;
  erpReplayed?: boolean;
}

/** Human-readable short number derived from the id (backend has no number field). */
export function receiptNumber(r: Pick<Receipt, 'id'>): string {
  return r.id.slice(0, 8).toUpperCase();
}
