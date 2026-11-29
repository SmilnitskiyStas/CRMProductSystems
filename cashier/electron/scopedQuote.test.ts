import { expect, it } from 'vitest';
import { addItem, priceCart } from '@shared/cart';
import { loyaltyContext } from '@shared/loyaltyContext';
import type { BenefitGrant, CatalogItem, LoyaltyMember, PromotionsState, SaleSubmitRequest } from '@shared/types';
import type { CatalogStore } from './catalogStore';
import { MemoryOutboxRepo } from './outboxMemory';
import { OutboxService } from './outbox';
import { mergeServerSale, OutboxSalesGateway } from './salesGateway';
import { receiptLines } from './print/layout';
const at = Date.parse('2026-10-29T12:00:00Z');
function setup() {
  let now = at; let cashier = 'c';
  const item: CatalogItem = { id: 'i', name: 'Original', barcodes: ['111'], price: 25, vatRate: 20, unit: 'kg',
    priceSnapshot: 'pb1.original', priceSnapshotExpiresAt: new Date(at + 3600000).toISOString() };
  const state: PromotionsState = { rules: [], storeTimeZone: null, etag: 'e', fetchedAt: null, syncing: false, error: null,
    promotionSnapshot: 'pr1.original', promotionSnapshotExpiresAt: new Date(at + 3600000).toISOString() };
  const repo = new MemoryOutboxRepo(); const sent: unknown[] = [];
  const outbox = new OutboxService(repo, { now: () => now, mergeServerSale, send: async p => { sent.push(p); return { kind: 'network' }; } });
  const gw = new OutboxSalesGateway(outbox, { findByBarcode: () => item } as unknown as CatalogStore,
    () => ({ storeId: 's', registerId: 'r', cashierId: cashier, cashierName: 'Operator', registerNumber: 1, registerName: 'R', storeName: 'S' }),
    () => now, () => [], () => null, () => state);
  const draft = { shiftId: 'shift', items: [{ barcode: '111', quantity: 2 }], paymentType: 'Cash' as const, paymentAmount: 60 };
  return { item, state, repo, outbox, gw, draft, sent, advance: (ms: number) => { now += ms; }, actor: (id: string) => { cashier = id; } };
}
it('confirmation enqueues the exact quoted prices/proofs after catalog and promotion renewal', async () => {
  const t = setup(); const quote = await t.gw.quote(t.draft); expect(quote.ok).toBe(true); if (!quote.ok) return;
  expect(t.repo.get('sale')).toBeNull(); t.item.price = 99; t.item.priceSnapshot = 'pb1.new'; t.state.promotionSnapshot = 'pr1.new';
  t.advance(1000); const request: SaleSubmitRequest = { ...t.draft, clientTransactionId: 'sale', quoteId: quote.quoteId, expectedTotal: 50 };
  const accepted = await t.gw.submit(request); expect(accepted.ok).toBe(true);
  const original = JSON.stringify(t.repo.get('sale')!.payload);
  expect(t.repo.get('sale')!.payload).toMatchObject({ expectedTotal: 50, promotionSnapshot: 'pr1.original',
    items: [{ priceSnapshot: 'pb1.original' }], occurredAt: new Date(at).toISOString() });
  t.advance(3600000); expect((await t.gw.submit(request)).ok).toBe(true);
  await t.outbox.syncNow(true); expect(JSON.stringify(t.repo.get('sale')!.payload)).toBe(original);
});
it.each(['expiry', 'operator', 'quantity', 'amount', 'expected'] as const)('rejects changed/expired quote before writing outbox: %s', async kind => {
  const t = setup(); const q = await t.gw.quote(t.draft); if (!q.ok) throw Error('quote failed');
  const r = { ...t.draft, clientTransactionId: 'sale', quoteId: q.quoteId, expectedTotal: 50 };
  if (kind === 'expiry') t.advance(300000); if (kind === 'operator') t.actor('other');
  if (kind === 'quantity') r.items = [{ barcode: '111', quantity: 3 }];
  if (kind === 'amount') r.paymentAmount = 49; if (kind === 'expected') r.expectedTotal = 49;
  expect((await t.gw.submit(r)).ok).toBe(false); expect(t.repo.get('sale')).toBeNull();
});
it('the same quote cannot become a second sale under another client id', async () => {
  const t = setup(); const q = await t.gw.quote(t.draft); if (!q.ok) throw Error('quote failed');
  expect((await t.gw.submit({ ...t.draft, clientTransactionId: 'one', quoteId: q.quoteId })).ok).toBe(true);
  expect((await t.gw.submit({ ...t.draft, clientTransactionId: 'two', quoteId: q.quoteId })).ok).toBe(false);
  expect(t.repo.get('two')).toBeNull();
});
it('scoped prices require a main-process quote and a known boundary shortens the hold', async () => {
  const t = setup(); expect((await t.gw.submit({ ...t.draft, clientTransactionId: 'missing' })).ok).toBe(false);
  t.item.priceSnapshotExpiresAt = new Date(at + 1000).toISOString(); const q = await t.gw.quote(t.draft);
  if (!q.ok) throw Error('quote failed'); expect(q.quoteExpiresAt).toBe(t.item.priceSnapshotExpiresAt);
  t.advance(1000); expect((await t.gw.submit({ ...t.draft, clientTransactionId: 'sale', quoteId: q.quoteId })).ok).toBe(false);
});

it('binds the benefit proof to the quote and queues it alongside the customer', async () => {
  const t = setup();
  const benefitGrant = {
    benefit: { id: 'benefit', code: '054455', name: 'Пенсійна знижка' },
    proof: 'bc1.original',
    expiresAt: new Date(at + 15_000).toISOString(),
  };
  const customer = {
    membershipId: null, customerId: 'customer', customerName: 'Customer', maskedPhone: null,
    balance: 0, tierId: null, tierName: null, tierDiscountPercent: null,
    loyaltyIdentificationProof: 'pc1.customer', loyaltyIdentificationExpiresAt: new Date(at + 60_000).toISOString(),
  };
  const draft = { ...t.draft, loyaltyMember: customer, benefitGrant };
  const quote = await t.gw.quote(draft);
  if (!quote.ok) throw Error(quote.message);
  expect(quote.quoteExpiresAt).toBe(benefitGrant.expiresAt);
  const submit = { ...draft, quoteId: quote.quoteId, clientTransactionId: 'sale' };
  expect((await t.gw.submit({ ...submit, benefitGrant: null })).ok).toBe(false);
  expect((await t.gw.submit(submit)).ok).toBe(true);
  expect(t.repo.get('sale')?.payload).toMatchObject({
    customerId: 'customer', loyaltyIdentificationProof: 'pc1.customer', benefitProof: 'bc1.original', expectedTotal: 50,
  });
  expect(t.repo.get('sale')?.receipt.benefit).toEqual(benefitGrant.benefit);
});

const tierMember: LoyaltyMember = {
  membershipId: 'member', customerId: null, customerName: 'Customer', maskedPhone: null,
  balance: 100, tierId: 'gold', tierName: 'Gold', tierDiscountPercent: 20, loyaltyEnabled: true,
  loyaltySnapshot: 'lo1.original', loyaltySnapshotExpiresAt: new Date(at + 60_000).toISOString(),
};

function benefitGrant(discountPercent: number, stackWithLoyaltyDiscount = false): BenefitGrant {
  return {
    benefit: {
      id: 'benefit', code: '054455', name: 'Пільга', discountPercent, stackWithLoyaltyDiscount,
      allowBonusRedemption: false, allowBonusAccrual: false,
    },
    proof: 'bc1.original', expiresAt: new Date(at + 15_000).toISOString(),
  };
}

it.each([
  { stack: false, promoPercent: 0, unitPrice: 70, benefit: 37.5, total: 87.5, promotion: false },
  { stack: true, promoPercent: 35, unitPrice: 56, benefit: 30, total: 70, promotion: false },
  { stack: false, promoPercent: 35, unitPrice: 65, benefit: 0, total: 81.25, promotion: true },
  { stack: false, promoPercent: 30, unitPrice: 70, benefit: 0, total: 87.5, promotion: true },
])('freezes the preview in the offline outbox with stack=$stack and promotion=$promoPercent', async (scenario) => {
  const t = setup();
  t.item.price = 100;
  if (scenario.promoPercent) t.state.rules = [{
    id: 'rule', versionId: 'version', name: 'Акція', createdAt: '2026-01-01T00:00:00Z',
    definition: { type: 'percent_off', targets: { itemIds: ['i'] }, params: { percent: scenario.promoPercent } },
  }];
  const grant = benefitGrant(30, scenario.stack);
  const cart = addItem([], t.item, '111', 1.25);
  const preview = priceCart(cart, t.state.rules, { storeId: 's', at, membership: loyaltyContext(tierMember) }, grant.benefit);
  expect(preview).toMatchObject({ total: scenario.total, benefitDiscountAmount: scenario.benefit });
  const draft = { ...t.draft, items: [{ barcode: '111', quantity: 1.25 }], paymentAmount: 100,
    loyaltyMember: tierMember, benefitGrant: grant };
  const quote = await t.gw.quote(draft);
  if (!quote.ok) throw Error(quote.message);
  expect(quote.sale).toMatchObject({ subtotal: preview.total, benefitDiscountAmount: preview.benefitDiscountAmount,
    loyaltyAccrualPending: false, items: [{ unitPrice: scenario.unitPrice, promoLabel: scenario.promotion ? 'Акція' : null }] });
  expect(quote.quoteExpiresAt).toBe(grant.expiresAt);
  t.item.price = 200;
  t.state.rules = [];
  const sale = await t.gw.submit({ ...draft, clientTransactionId: 'sale', quoteId: quote.quoteId, expectedTotal: preview.total });
  if (!sale.ok) throw Error(sale.message);
  expect(sale.sale).toMatchObject({ subtotal: preview.total, benefitDiscountAmount: preview.benefitDiscountAmount,
    items: quote.sale.items, change: 100 - preview.total });
  expect(receiptLines(sale.sale, 32).join(' ')).not.toContain('Бонуси будуть нараховані');
  const payload = t.repo.get('sale')!.payload;
  expect(payload).toMatchObject({
    benefitProof: grant.proof, expectedTotal: preview.total, loyaltySnapshot: tierMember.loyaltySnapshot,
    expectedPriceSegments: [{ line: 0, quantity: 1.25, unitPrice: scenario.unitPrice,
      ruleId: scenario.promotion ? 'rule' : null, versionId: scenario.promotion ? 'version' : null }],
  });
  t.advance(30_000);
  await t.outbox.syncNow(true);
  expect(t.sent).toEqual([[payload]]);
});

it.each([
  { unitPrice: 100, percent: 30, stack: false, total: 140.01, benefit: 60, winningUnitPrice: 70 },
  { unitPrice: 10, percent: 0.01, stack: true, total: 20.01, benefit: 0, winningUnitPrice: 10 },
])('keeps bundle segments when the competing benefit is $percent%', async (scenario) => {
  const t = setup();
  t.item.price = scenario.unitPrice;
  t.state.rules = [{
    id: 'rule', versionId: 'version', name: '2+1', createdAt: '2026-01-01T00:00:00Z',
    definition: { type: 'buy_n_get_m', targets: { itemIds: ['i'] }, params: { buyQty: 2, getQty: 1, getPrice: 0.01 } },
  }];
  const grant = benefitGrant(scenario.percent, scenario.stack);
  const draft = { ...t.draft, benefitGrant: grant, loyaltyMember: tierMember, items: [{ barcode: '111', quantity: 3 }] };
  const quote = await t.gw.quote(draft);
  if (!quote.ok) throw Error(quote.message);
  expect(quote.sale).toMatchObject({ subtotal: scenario.total, benefitDiscountAmount: scenario.benefit, items: [
    { quantity: 2, unitPrice: scenario.winningUnitPrice, total: 2 * scenario.winningUnitPrice, promoLabel: null },
    { quantity: 1, unitPrice: 0.01, total: 0.01, promoLabel: '2+1' },
  ] });
  const sale = await t.gw.submit({ ...draft, clientTransactionId: 'sale', quoteId: quote.quoteId, paymentAmount: 200 });
  expect(sale.ok).toBe(true);
  expect(t.repo.get('sale')?.payload.expectedPriceSegments).toEqual([
    { line: 0, quantity: 2, unitPrice: scenario.winningUnitPrice, ruleId: null, versionId: null },
    { line: 0, quantity: 1, unitPrice: 0.01, ruleId: 'rule', versionId: 'version' },
  ]);
});

it('rounds the unit discount and the fractional segment totals separately', async () => {
  const t = setup();
  t.item.price = 1.5;
  const grant = benefitGrant(1);
  const cart = addItem([], t.item, '111', 0.25);
  const preview = priceCart(cart, [], { storeId: 's', at }, grant.benefit);
  expect(preview).toMatchObject({ total: 0.37, benefitDiscountAmount: 0.01 });
  const quote = await t.gw.quote({ ...t.draft, benefitGrant: grant, items: [{ barcode: '111', quantity: 0.25 }] });
  if (!quote.ok) throw Error(quote.message);
  expect(quote.sale).toMatchObject({ subtotal: 0.37, benefitDiscountAmount: 0.01, items: [{ unitPrice: 1.48 }] });
});

it('rounds a half-kopeck benefit on a high unit price away from zero', () => {
  const t = setup();
  t.item.price = 25_000.30;
  const cart = addItem([], t.item, '111');
  const preview = priceCart(cart, [], { storeId: 's', at }, benefitGrant(5).benefit);
  expect(preview).toMatchObject({ total: 23_750.28, benefitDiscountAmount: 1250.02 });
});

it('validates the benefit expiration again when confirming a quote', async () => {
  const t = setup();
  const draft = { ...t.draft, benefitGrant: benefitGrant(10) };
  const quote = await t.gw.quote(draft);
  if (!quote.ok) throw Error(quote.message);
  t.advance(15_000);
  expect(await t.gw.submit({ ...draft, clientTransactionId: 'sale', quoteId: quote.quoteId })).toMatchObject({ ok: false });
  expect(t.repo.get('sale')).toBeNull();
});
