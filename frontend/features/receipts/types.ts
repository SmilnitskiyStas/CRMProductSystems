export type ReceiptStatus = "draft" | "ordered" | "in_transit" | "received" | "cancelled";

// Opaque sort keys passed straight through to GET /api/receipts's `sortBy` query param —
// must match the backend contract's sort-key strings exactly (TASK-628-frontend brief).
export type ReceiptSortBy = "createdat" | "status" | "supplier" | "destination" | "expectedat";

export interface ReceiptItemDto {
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

export interface ReceiptDto {
  receivingWork?: import('./category-contracts').ReceiptWork | null;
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
  items: ReceiptItemDto[];
  /** TASK-755: "auto_replenishment" = draft produced by the daily auto-order cron. */
  source?: "manual" | "auto_replenishment";
  takenByUserId?: string | null;
  takenByName?: string | null;
  takenAt?: string | null;
  /** TASK-757: set when the order was sent to the supplier. */
  orderedAt?: string | null;
  orderedByName?: string | null;
  receivingFingerprint?: string | null;
  erpDocumentId?: string | null;
  erpPostingId?: string | null;
  erpReplayed?: boolean;
}

export interface UpdateReceiptHeaderPayload {
  supplierId?: string | null;
  notes?: string | null;
  expectedAt?: string | null;
  /** Backend cannot tell absent from null: set true to remove the expected date. */
  clearExpectedAt?: boolean;
}

export interface AddReceiptItemPayload {
  productId: string;
  quantityOrdered: number;
  pricePurchase?: number | null;
}

export interface CreateReceiptRequest {
  supplierId?: string | null;
  destinationStoreId: string;
  viaCentralStore: boolean;
  expectedAt?: string | null;
  notes?: string | null;
  items: {
    productId: string;
    quantityOrdered: number;
    pricePurchase?: number | null;
    expiryDate?: string | null;
    batchNumber?: string | null;
  }[];
}

export interface UpdateItemPayload {
  itemId: string;
  /** Drafts only (>0); 409 if the draft is taken by another user. */
  quantityOrdered?: number;
  quantityReceived?: number | null;
  pricePurchase?: number | null;
  expiryDate?: string | null;
  batchNumber?: string | null;
  discrepancyNotes?: string | null;
}

// Display labels moved to i18n messages under `Dashboard.receipts.status` (i18n Block 2b,
// TASK-380) — this Record<ReceiptStatus, string> is intentionally gone. Components render
// the label via `useTranslations("Dashboard.receipts.status")` keyed by the status value
// itself. Colors stay here since they're not language-dependent.

export const RECEIPT_STATUS_COLOR: Record<ReceiptStatus, { bg: string; text: string }> = {
  draft: { bg: "#111827", text: "var(--text-secondary)" },
  ordered: { bg: "#1E1B2E", text: "#A78BFA" },
  in_transit: { bg: "#1C2A3A", text: "#60A5FA" },
  received: { bg: "#052E16", text: "#4ADE80" },
  cancelled: { bg: "#1F0A0A", text: "#F87171" },
};
