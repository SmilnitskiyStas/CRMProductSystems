import { describe, expect, it } from 'vitest';
import type { CatalogItem, LoyaltyMember, PromotionsState } from '@shared/types';
import { loyaltyContext } from '@shared/loyaltyContext';
import { applyPromotions } from '@shared/promotions/engine';
import type { CatalogStore } from './catalogStore';
import { mapLoyaltyMember } from './loyalty';
import { OutboxService, type OutboxPayload } from './outbox';
import { MemoryOutboxRepo } from './outboxMemory';
import { mergeServerSale, OutboxSalesGateway } from './salesGateway';

const at = Date.parse('2026-10-29T10:00:00Z');
const member: LoyaltyMember = { membershipId: 'm', customerId: null, customerName: 'Synthetic', maskedPhone: null,
  balance: 100, tierId: 'gold', tierName: 'Gold', tierDiscountPercent: 25, loyaltyEnabled: true,
  loyaltySnapshot: 'lo1.original', loyaltySnapshotExpiresAt: '2026-11-10T00:00:00Z' };
const item: CatalogItem = { id: 'i', name: 'Item', barcodes: ['111'], price: 100, vatRate: 20, unit: 'pcs',
  priceSnapshot: 'p1.original', priceSnapshotExpiresAt: '2026-11-10T00:00:00Z' };
function setup() {
  const repo = new MemoryOutboxRepo(); const sent: OutboxPayload[][] = [];
  const outbox = new OutboxService(repo, { send: async rows => { sent.push(rows); return { kind: 'network' }; }, now: () => at, mergeServerSale });
  const state: PromotionsState = { rules: [], etag: 'e1', fetchedAt: null, syncing: false, error: null, storeTimeZone: null,
    promotionSnapshot: 'pr1.original', promotionSnapshotExpiresAt: '2026-11-10T00:00:00Z' };
  const gateway = new OutboxSalesGateway(outbox, { findByBarcode: () => item } as unknown as CatalogStore,
    () => ({ storeId: 'store', cashierId: 'cashier', registerNumber: 1, registerName: 'R', storeName: 'S', cashierName: 'C' }),
    () => at, () => [], () => null, () => state);
  return { repo, sent, outbox, gateway };
}
const request = (m: LoyaltyMember) => ({ clientTransactionId: 'sale', shiftId: 's', items: [{ barcode: '111', quantity: 1 }],
  paymentType: 'Cash' as const, paymentAmount: 100, loyaltyMember: m });

describe('certified loyalty receipt', () => {
  it('maps all certified fields from authenticated resolution', () => {
    const result = mapLoyaltyMember(member);
    expect(result.loyaltySnapshot).toBe('lo1.original'); expect(result.loyaltyEnabled).toBe(true);
    expect(result.loyaltySnapshotExpiresAt).toBe(member.loyaltySnapshotExpiresAt);
  });
  it('queues a physical card with its CRM link and ordinary basket pricing', async () => {
    const t = setup();
    const physical = mapLoyaltyMember({
      customerId: 'crm-id', customerName: 'Physical card holder', maskedPhone: null,
      loyaltyIdentificationProof: 'pc1.original', loyaltyIdentificationExpiresAt: '2026-11-10T00:00:00Z',
    });
    expect(loyaltyContext(physical)).toBeNull();
    expect((await t.gateway.submit(request(physical))).ok).toBe(true);
    const payload = t.repo.get('sale')!.payload;
    expect(payload).toMatchObject({ customerId: 'crm-id', loyaltyIdentificationProof: 'pc1.original',
      expectedTotal: 100, items: [{ barcode: '111', quantity: 1, priceSnapshot: 'p1.original' }] });
    expect(payload).not.toHaveProperty('loyaltyMembershipId');
    expect(payload).not.toHaveProperty('loyaltySnapshot');
  });
  it.each([null, '', 'expired', 'invalid'])('does not create a new receipt with unusable terms: %s', async bad => {
    const t = setup(); const m = { ...member };
    if (bad === 'expired') m.loyaltySnapshotExpiresAt = '2026-10-01T00:00:00Z';
    else if (bad === 'invalid') m.loyaltySnapshotExpiresAt = 'invalid';
    else m.loyaltySnapshot = bad;
    expect((await t.gateway.submit(request(m))).ok).toBe(false); expect(t.repo.get('sale')).toBeNull();
  });
  it('freezes the proof and tier segments across lost replies, cache updates and UI retries', async () => {
    const t = setup(); const m = { ...member };
    expect((await t.gateway.submit(request(m))).ok).toBe(true);
    const original = JSON.stringify(t.repo.get('sale')!.payload);
    expect(JSON.parse(original)).toMatchObject({ loyaltySnapshot: 'lo1.original', expectedTotal: 75, items: [{ barcode: '111', quantity: 1, priceSnapshot: 'lc1.p1.original' }],
      expectedPriceSegments: [{ line: 0, quantity: 1, unitPrice: 75, ruleId: null, versionId: null }] });
    await t.outbox.syncNow(true);
    m.loyaltySnapshot = null; m.tierDiscountPercent = 90;
    expect((await t.gateway.submit(request(m))).ok).toBe(true);
    await t.outbox.syncNow(true);
    expect(t.sent).toHaveLength(2); expect(JSON.stringify(t.sent[0][0])).toBe(original); expect(JSON.stringify(t.sent[1][0])).toBe(original);
  });
  it('preview and receipt both suppress member benefits when the program was disabled', async () => {
    const m = { ...member, loyaltyEnabled: false, tierDiscountPercent: 0 };
    const t = setup(); await t.gateway.submit(request(m)); expect(t.repo.get('sale')!.payload.expectedTotal).toBe(100);
    const lines = applyPromotions([{ itemId: 'i', categoryId: null, unitPrice: 100, quantity: 1 }], [{ id: 'r', versionId: 'v',
      name: 'Members', createdAt: '2026-01-01T00:00:00Z', definition: { type: 'percent_off', params: { percent: 50 }, audience: { kind: 'loyalty_member' } } }],
      { storeId: 's', at, membership: loyaltyContext(m) });
    expect(lines[0][0].unitPrice).toBe(100);
  });
});
