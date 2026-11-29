import { describe, expect, it } from 'vitest';
import type { CatalogItem, PromotionsState } from '@shared/types';
import type { CatalogStore } from './catalogStore';
import { MemoryPromotionsPersistence, PromotionsStore, type SyncPromotionsWire } from './promotions';
import { MemoryOutboxRepo } from './outboxMemory';
import { OutboxService, type OutboxPayload } from './outbox';
import { mergeServerSale, OutboxSalesGateway } from './salesGateway';

const at = Date.parse('2026-10-29T10:00:00Z');
const wire = (over: Partial<SyncPromotionsWire> = {}): SyncPromotionsWire => ({
  etag: 'e1', notModified: false, serverTime: new Date(at).toISOString(), storeTimeZone: 'Europe/Kyiv',
  promotionSnapshot: 'pr1.original', promotionSnapshotExpiresAt: '2026-11-10T10:00:00Z', rules: [], ...over,
});

describe('offline promotion provenance', () => {
  it('renews the lease on notModified, persists it through restart and clears it on reactivation', async () => {
    const p = new MemoryPromotionsPersistence();
    const replies = [wire(), wire({ notModified: true, promotionSnapshot: 'pr1.renewed' })];
    const store = new PromotionsStore(p, async () => replies.shift()!);
    await store.sync(); await store.sync();
    const restarted = new PromotionsStore(p, async () => { throw Error('offline'); });
    restarted.load(); await restarted.sync();
    expect(restarted.state()).toMatchObject({ promotionSnapshot: 'pr1.renewed', etag: 'e1', error: 'offline' });
    restarted.clear(); expect(restarted.state().promotionSnapshot).toBeNull(); expect(p.stored).toBeNull();
  });

  it('does not pair a notModified lease with a different cached set', async () => {
    const p = new MemoryPromotionsPersistence();
    const replies = [wire(), wire({ notModified: true, etag: 'e2', promotionSnapshot: 'pr1.other' })];
    const store = new PromotionsStore(p, async () => replies.shift()!);
    await store.sync(); await store.sync();
    expect(store.state().promotionSnapshot).toBe('pr1.original'); expect(store.state().error).toBeTruthy();
    expect(p.stored?.etag).toBe('e1');
  });

  it('removes the old lease when an older server supplies a replacement set without proof', async () => {
    const p = new MemoryPromotionsPersistence();
    const replies = [wire(), wire({ etag: 'e2', promotionSnapshot: undefined, promotionSnapshotExpiresAt: undefined })];
    const store = new PromotionsStore(p, async () => replies.shift()!);
    await store.sync(); await store.sync();
    expect(store.state()).toMatchObject({ etag: 'e2', promotionSnapshot: null, promotionSnapshotExpiresAt: null });
  });

  const item: CatalogItem = { id: 'item', name: 'Original', barcodes: ['111'], price: 10, vatRate: 20, unit: 'pcs',
    priceSnapshot: 'p1.base', priceSnapshotExpiresAt: '2026-11-10T10:00:00Z' };
  function setup(over: Partial<PromotionsState> = {}) {
    const repo = new MemoryOutboxRepo(); const sent: OutboxPayload[][] = [];
    const outbox = new OutboxService(repo, { send: async p => { sent.push(p); return { kind: 'network' }; }, now: () => at, mergeServerSale });
    const state: PromotionsState = { rules: [], etag: 'e1', fetchedAt: null, syncing: false, error: null,
      storeTimeZone: null, promotionSnapshot: 'pr1.original', promotionSnapshotExpiresAt: '2026-11-10T10:00:00Z', ...over };
    const gateway = new OutboxSalesGateway(outbox, { findByBarcode: () => item } as unknown as CatalogStore,
      () => ({ storeId: 'store', cashierId: 'cashier', registerNumber: 1, registerName: 'R', storeName: 'S', cashierName: 'C' }),
      () => at, () => [], () => 'Asia/Tokyo', () => state);
    return { repo, sent, outbox, gateway, state };
  }
  const request = { clientTransactionId: 'sale', shiftId: 'shift', items: [{ barcode: '111', quantity: 2 }],
    paymentType: 'Cash' as const, paymentAmount: 20 };

  it.each([null, '', 'expired', 'invalid'])('blocks a new receipt without a usable lease: %s', async bad => {
    const t = setup(bad === 'expired' || bad === 'invalid'
      ? { promotionSnapshotExpiresAt: bad === 'expired' ? '2026-10-01T00:00:00Z' : 'invalid' }
      : { promotionSnapshot: bad });
    expect((await t.gateway.submit(request)).ok).toBe(false); expect(t.repo.get('sale')).toBeNull();
  });

  it('keeps the exact original source and segments on lost reply, cache refresh and UI retry', async () => {
    const t = setup();
    const result = await t.gateway.submit(request); expect(result.ok).toBe(true);
    const original = JSON.stringify(t.repo.get('sale')!.payload);
    expect(JSON.parse(original)).toMatchObject({ promotionSnapshot: 'pr1.original',
      expectedPriceSegments: [{ line: 0, quantity: 2, unitPrice: 10, ruleId: null, versionId: null }] });
    await t.outbox.syncNow(true);
    t.state.promotionSnapshot = null; t.state.promotionSnapshotExpiresAt = null;
    expect((await t.gateway.submit(request)).ok).toBe(true); // replay precedes lease validity checks
    await t.outbox.syncNow(true);
    expect(t.sent).toHaveLength(2);
    expect(JSON.stringify(t.sent[0][0])).toBe(original); expect(JSON.stringify(t.sent[1][0])).toBe(original);
  });

  it('binds each promoted segment to the immutable version used locally', async () => {
    const t = setup({ rules: [{ id: 'rule', versionId: 'version', name: 'Original -10%', createdAt: '2026-01-01T00:00:00Z',
      definition: { type: 'percent_off', targets: { itemIds: ['item'] }, params: { percent: 10 } } }] });
    await t.gateway.submit(request);
    expect(t.repo.get('sale')!.payload).toMatchObject({ expectedTotal: 18,
      expectedPriceSegments: [{ line: 0, quantity: 2, unitPrice: 9, ruleId: 'rule', versionId: 'version' }] });
  });
});
