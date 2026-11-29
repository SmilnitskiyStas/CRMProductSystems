import { loyaltyContext } from '@shared/loyaltyContext';
import { randomUUID } from 'node:crypto';
import type { BenefitIdentity, SaleReceipt, SaleSubmitRequest, SaleGatewayResult, PromotionsState } from '@shared/types';
import { toKop, fromKop } from '@shared/money';
import { priceCheckout, type PromotionLine, type PromotionRule } from '@shared/promotions/engine';
import type { CatalogStore } from './catalogStore';
import { localReceiptNo, type OutboxRow, type OutboxService } from './outbox';

/**
 * Where completed sales go. The sale is always written to the local outbox first (the UI succeeds
 * immediately with a provisional local receipt number); a background worker delivers it to
 * POST /api/pos/sales/batch. See outbox.ts.
 */
export interface SalesGateway {
  submit(request: SaleSubmitRequest): Promise<SaleGatewayResult>;
  quote(request: Omit<SaleSubmitRequest, 'clientTransactionId'>): Promise<SaleGatewayResult>;
}

export interface SaleItemWire {
  productName: string;
  barcode: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  total: number;
  promotionRuleId?: string | null;
  promotionLabel?: string | null;
  vatRate?: number | null;
  vatAmount?: number | null;
}
export interface SaleWire {
  loyaltyAccrued?: number | null;
  loyaltyRedeemed?: number | null;
  loyaltyBalance?: number | null;
  benefit?: BenefitIdentity | null;
  benefitDiscountAmount?: number | null;
  customerName?: string | null;
  transactionId: string;
  receiptNumber: string;
  subtotal: number;
  paymentType: string;
  paymentAmount: number;
  change: number;
  fiscalStatus: string;
  fiscalNumber: string | null;
  createdAt: string;
  items: SaleItemWire[];
}

/** Folds the server's view of the sale (final receipt no., fiscal data, discounts) into the local snapshot. */
export function mergeServerSale(row: OutboxRow, sale: unknown | null): SaleReceipt {
  const w = sale as SaleWire | null;
  if (!w?.receiptNumber) return row.receipt;
  return {
    ...row.receipt,
    transactionId: w.transactionId,
    receiptNumber: w.receiptNumber,
    subtotal: w.subtotal,
    fiscalStatus: w.fiscalStatus,
    fiscalNumber: w.fiscalNumber,
    createdAt: w.createdAt,
    local: false,
    customerName: w.customerName ?? row.receipt.customerName,
    loyaltyAccrued: w.loyaltyAccrued ?? undefined,
    loyaltyRedeemed: w.loyaltyRedeemed ?? undefined,
    loyaltyBalance: w.loyaltyBalance ?? undefined,
    benefit: w.benefit ?? row.receipt.benefit,
    benefitDiscountAmount: w.benefitDiscountAmount ?? row.receipt.benefitDiscountAmount,
    loyaltyAccrualPending: false,
    // the server's lines are authoritative (promotions split a line into sub-lines)
    items: w.items.map((i) => ({
      name: i.productName,
      barcode: i.barcode,
      quantity: i.quantity,
      // SaleItemDto.UnitPrice is the REGULAR price; the net price per unit is Total / Quantity
      unitPrice: i.quantity > 0 ? Math.round((i.total / i.quantity) * 100) / 100 : i.unitPrice,
      total: i.total,
      promoLabel: i.promotionLabel ?? null,
      regularUnitPrice: i.unitPrice,
      vatRate: i.vatRate,
      vatAmount: i.vatAmount,
    })),
    // tendered amount stays as the cashier saw it (a replayed duplicate echoes the total); change follows the real total
    change: row.receipt.paymentType.toLowerCase() === 'card' ? 0 : Math.max(0, fromKop(toKop(row.receipt.paymentAmount) - toKop(w.subtotal))),
    // the server re-priced the sale: remember what the cashier saw first
    localTotal:
      Math.abs(w.subtotal - row.receipt.subtotal) >= 0.005 ? (row.receipt.localTotal ?? row.receipt.subtotal) : row.receipt.localTotal,
  };
}

export interface ReceiptContext {
  registerId?: string;
  storeId: string;
  cashierId: string;
  registerNumber: number;
  registerName: string;
  storeName: string | null;
  cashierName: string;
}

export class OutboxSalesGateway implements SalesGateway {
  private readonly quotes = new Map<string, { row: OutboxRow; expires: number; context: string; intent: string; consumed?: string }>();
  private contextKey(c: ReceiptContext) { return JSON.stringify([c.storeId, c.registerId, c.cashierId]); }
  private intent(r: SaleSubmitRequest) {
    return JSON.stringify([
      r.shiftId, r.items, r.loyaltyMember?.membershipId ?? null, r.loyaltyMember?.customerId ?? null,
      r.loyaltyMember?.loyaltySnapshot ?? null,
      r.loyaltyMember?.loyaltyIdentificationProof ?? null,
      r.benefitGrant?.proof ?? null,
    ]);
  }
  constructor(
    private readonly outbox: OutboxService,
    private readonly catalog: CatalogStore,
    private readonly context: () => ReceiptContext | null,
    private readonly now: () => number = Date.now,
    private readonly rules: () => readonly PromotionRule[] = () => [],
    private readonly storeTimeZone: () => string | null = () => null,
    // Production always supplies this. Omission preserves the legacy gateway seam and queued protocol.
    private readonly promotionState?: () => PromotionsState,
  ) {}

  async submit(request: SaleSubmitRequest): Promise<SaleGatewayResult> {
    const prior = this.outbox.getRow(request.clientTransactionId);
    if (prior) return { ok: true, sale: prior.receipt };
    if (request.quoteId) return this.confirmQuote(request);
    return this.build(request, false);
  }
  async quote(request: Omit<SaleSubmitRequest, 'clientTransactionId'>): Promise<SaleGatewayResult> {
    for (const [key, value] of this.quotes) if (value.expires <= this.now()) this.quotes.delete(key);
    if (this.quotes.size >= 20) this.quotes.delete(this.quotes.keys().next().value!);
    return this.build({ ...request, quoteId: undefined, expectedTotal: undefined, clientTransactionId: randomUUID(), paymentType: 'Card', paymentAmount: 0 }, true);
  }
  private confirmQuote(request: SaleSubmitRequest): SaleGatewayResult {
    const q = this.quotes.get(request.quoteId!); const ctx = this.context();
    if (!q || !ctx || q.expires <= this.now() || q.context !== this.contextKey(ctx) || q.intent !== this.intent(request)
      || q.consumed && q.consumed !== request.clientTransactionId)
      return { ok: false, kind: 'failed', message: 'Підтвердження ціни завершилося або кошик змінено. Відкрийте оплату знову.' };
    const total = q.row.receipt.subtotal;
    if (!['Cash', 'Card'].includes(request.paymentType) || !Number.isFinite(request.paymentAmount) || request.paymentAmount < 0
      || request.paymentAmount > 9999999999.99 || fromKop(toKop(request.paymentAmount)) !== request.paymentAmount
      || request.paymentType === 'Cash' && toKop(request.paymentAmount) < toKop(total)
      || request.expectedTotal !== undefined && toKop(request.expectedTotal) !== toKop(total))
      return { ok: false, kind: 'failed', message: 'Сума оплати не відповідає підтвердженому чеку.' };
    const row = structuredClone(q.row); const local = localReceiptNo(ctx.registerNumber, this.outbox.nextSeq());
    row.clientTransactionId = request.clientTransactionId; row.localReceiptNo = local;
    row.payload.clientTransactionId = request.clientTransactionId; row.payload.paymentType = request.paymentType;
    row.payload.paymentAmount = request.paymentType === 'Card' ? total : request.paymentAmount;
    Object.assign(row.receipt, { receiptNumber: local, localReceiptNo: local, clientTransactionId: request.clientTransactionId,
      paymentType: request.paymentType, paymentAmount: row.payload.paymentAmount,
      change: request.paymentType === 'Card' ? 0 : fromKop(toKop(request.paymentAmount) - toKop(total)) });
    this.outbox.enqueue(row); q.consumed = request.clientTransactionId;
    return { ok: true, sale: row.receipt };
  }
  private async build(request: SaleSubmitRequest, quoteOnly: boolean): Promise<SaleGatewayResult> {
    const existing = this.outbox.getRow(request.clientTransactionId);
    if (existing) return { ok: true, sale: existing.receipt }; // renderer retry of the same sale

    const ctx = this.context();
    if (!ctx) return { ok: false, kind: 'unauthorized', message: 'Сесію завершено. Увійдіть за PIN-кодом знову.' };
    if (request.items.length === 0) return { ok: false, kind: 'failed', message: 'Кошик порожній.' };

    const nowMs = this.now();
    let quoteExpiry = nowMs + 5 * 60 * 1000;
    const promotionState = this.promotionState?.();
    if (this.promotionState && (!promotionState?.promotionSnapshot
      || !promotionState.promotionSnapshotExpiresAt
      || !Number.isFinite(Date.parse(promotionState.promotionSnapshotExpiresAt))
      || Date.parse(promotionState.promotionSnapshotExpiresAt) < nowMs)) {
      return { ok: false, kind: 'failed', message: 'Оновіть акції каси для підтвердження версій перед новим продажем.' };
    }
    if (promotionState && request.items.length > 100)
      return { ok: false, kind: 'failed', message: 'У цьому чеку дозволено до 100 позицій.' };
    if (promotionState) {
      const wholeUnits = request.items.reduce((n, i) => n + Math.floor(i.quantity), 0);
      if (promotionState.rules.length > 128 || wholeUnits > 2000 || wholeUnits * promotionState.rules.length > 200000)
        return { ok: false, kind: 'failed', message: 'Кошик перевищує межі offline-розрахунку акцій.' };
    }
    const member = request.loyaltyMember ?? null;
    const benefit = request.benefitGrant;
    if (benefit) {
      const expires = Date.parse(benefit.expiresAt);
      if (!benefit.proof || !Number.isFinite(expires) || expires <= nowMs)
        return { ok: false, kind: 'failed', message: 'Повторно відскануйте пільговий код або приберіть його з чека.' };
      quoteExpiry = Math.min(quoteExpiry, expires);
    }
    if (promotionState && member?.membershipId && (!member.loyaltySnapshot || !member.loyaltySnapshotExpiresAt
      || !Number.isFinite(Date.parse(member.loyaltySnapshotExpiresAt)) || Date.parse(member.loyaltySnapshotExpiresAt) < nowMs))
      return { ok: false, kind: 'failed', message: 'Повторно ідентифікуйте клієнта онлайн, щоб підтвердити умови бонусів.' };
    if (member && !member.membershipId) {
      const expires = Date.parse(member.loyaltyIdentificationExpiresAt ?? '');
      if (!member.customerId || !member.loyaltyIdentificationProof || !Number.isFinite(expires) || expires <= nowMs)
        return { ok: false, kind: 'failed', message: 'Повторно ідентифікуйте клієнта за фізичною карткою.' };
      quoteExpiry = Math.min(quoteExpiry, expires);
    }
    // The server verifies these cached prices and the original total; it never silently replaces them.
    const resolved: { name: string; barcode: string; regular: number; vatRate: number; priceSnapshot: string; line: PromotionLine }[] = [];
    for (const expiry of [promotionState?.promotionSnapshotExpiresAt, member?.loyaltySnapshotExpiresAt])
      if (expiry) quoteExpiry = Math.min(quoteExpiry, Date.parse(expiry));
    for (const line of request.items) {
      const barcode = line.barcode.trim();
      const item = this.catalog.findByBarcode(barcode);
      if (!item || item.price == null) {
        return { ok: false, kind: 'failed', message: `Товар зі штрихкодом ${line.barcode} відсутній у локальному каталозі.` };
      }
      if (!item.priceSnapshot) {
        return { ok: false, kind: 'failed', message: 'Оновіть каталог каси перед новим продажем, щоб підтвердити ціни та ПДВ.' };
      }
      if (!quoteOnly && item.priceSnapshot.startsWith('pb1.'))
        return { ok: false, kind: 'failed', message: 'Підтвердіть ціну в діалозі оплати.' };
      if (!item.priceSnapshotExpiresAt || !Number.isFinite(Date.parse(item.priceSnapshotExpiresAt))
        || Date.parse(item.priceSnapshotExpiresAt) <= nowMs) {
        return { ok: false, kind: 'failed', message: 'Термін підтвердження цін минув. Оновіть каталог каси.' };
      }
      quoteExpiry = Math.min(quoteExpiry, Date.parse(item.priceSnapshotExpiresAt));
      resolved.push({
        name: item.name,
        barcode,
        regular: item.price,
        vatRate: item.vatRate,
        priceSnapshot: item.priceSnapshot,
        line: { itemId: item.id, categoryId: item.categoryId ?? null, unitPrice: item.price, quantity: line.quantity },
      });
    }
    const rules = promotionState?.rules ?? this.rules();
    const segments = priceCheckout(resolved.map((r) => r.line), rules, {
      storeId: ctx.storeId,
      at: nowMs,
      storeTimeZone: promotionState ? promotionState.storeTimeZone : this.storeTimeZone(),
      membership: loyaltyContext(member),
    }, benefit?.benefit);
    let totalKop = 0;
    let benefitDiscountKop = 0;
    const items: SaleReceipt['items'] = [];
    resolved.forEach((r, i) => {
      for (const s of segments[i]) {
        totalKop += s.totalKop;
        benefitDiscountKop += s.benefitDiscountKop;
        items.push({
          name: r.name,
          barcode: r.barcode,
          quantity: s.quantity,
          unitPrice: s.unitPrice,
          total: fromKop(s.totalKop),
          promoLabel: s.label,
          regularUnitPrice: r.regular,
          vatRate: r.vatRate,
        });
      }
    });
    const expectedPriceSegments = segments.flatMap((line, i) => line.map(s => ({
      line: i, quantity: s.quantity, unitPrice: s.unitPrice, ruleId: s.ruleId ?? null,
      versionId: s.ruleId ? rules.find(r => r.id === s.ruleId)?.versionId ?? null : null,
    })));
    if (promotionState && expectedPriceSegments.length > 2000)
      return { ok: false, kind: 'failed', message: 'Забагато цінових сегментів у чеку.' };
    const total = fromKop(totalKop);
    const isCard = request.paymentType === 'Card';
    if (!isCard && toKop(request.paymentAmount) < totalKop) {
      return { ok: false, kind: 'failed', message: 'Отримана сума менша за суму чека.' };
    }

    const seq = quoteOnly ? 0 : this.outbox.nextSeq();
    const local = localReceiptNo(ctx.registerNumber, seq);
    const receipt: SaleReceipt = {
      transactionId: '',
      receiptNumber: local,
      localReceiptNo: local,
      local: true,
      clientTransactionId: request.clientTransactionId,
      subtotal: total,
      paymentType: request.paymentType,
      paymentAmount: isCard ? total : request.paymentAmount,
      change: isCard ? 0 : fromKop(toKop(request.paymentAmount) - totalKop),
      fiscalStatus: 'offline',
      fiscalNumber: null,
      createdAt: new Date(nowMs).toISOString(),
      items,
      storeName: ctx.storeName,
      registerNumber: ctx.registerNumber,
      registerName: ctx.registerName,
      cashierName: ctx.cashierName,
      customerName: member?.customerName ?? null,
      benefit: benefit?.benefit,
      ...(benefit ? { benefitDiscountAmount: fromKop(benefitDiscountKop) } : {}),
      loyaltyAccrualPending: Boolean(loyaltyContext(member)) && benefit?.benefit.allowBonusAccrual !== false,
      tierName: member?.tierName ?? null,
    };
    const row: OutboxRow = {
      clientTransactionId: request.clientTransactionId,
      payload: {
        shiftId: request.shiftId,
        items: resolved.map((r, i) => ({ barcode: r.barcode, quantity: request.items[i].quantity,
          priceSnapshot: promotionState && member?.loyaltySnapshot ? `lc1.${r.priceSnapshot}` : r.priceSnapshot })),
        expectedTotal: receipt.subtotal,
        ...(promotionState?.promotionSnapshot ? {
          promotionSnapshot: promotionState.promotionSnapshot,
          expectedPriceSegments,
        } : {}),
        paymentType: request.paymentType,
        paymentAmount: receipt.paymentAmount,
        clientTransactionId: request.clientTransactionId,
        cashierId: ctx.cashierId,
        occurredAt: receipt.createdAt,
        ...(benefit ? { benefitProof: benefit.proof } : {}),
        ...(member ? {
          ...(member.membershipId ? { loyaltyMembershipId: member.membershipId } : {}),
          ...(promotionState && member.loyaltySnapshot ? { loyaltySnapshot: member.loyaltySnapshot } : {}),
          ...(member.loyaltyIdentificationProof ? { loyaltyIdentificationProof: member.loyaltyIdentificationProof }
            : !promotionState && member.loyaltySnapshot ? { loyaltyIdentificationProof: member.loyaltySnapshot } : {}),
          ...(member.customerId ? { customerId: member.customerId } : {}) } : {}),
      },
      status: 'pending',
      attempts: 0,
      lastError: null,
      createdAt: nowMs,
      nextAttemptAt: 0,
      localReceiptNo: local,
      serverReceiptNo: null,
      receipt,
    };
    if (quoteOnly) {
      this.quotes.set(request.clientTransactionId, { row, expires: quoteExpiry, context: this.contextKey(ctx), intent: this.intent(request) });
      return { ok: true, sale: receipt, quoteId: request.clientTransactionId, quoteExpiresAt: new Date(quoteExpiry).toISOString() };
    }
    this.outbox.enqueue(row);
    return { ok: true, sale: receipt };
  }
}
