import { describe, expect, it } from 'vitest';
import { MemoryCatalogPersistence } from './catalogStore';
import { ScopedCatalogStore, catalogRefreshDelay, type ScopedCatalogPage } from './scopedCatalogStore';
const at = Date.parse('2026-10-29T12:00:00Z');
const binding = { serverUrl: 'https://test.invalid', storeId: 's', registerId: 'r' };
const item = (id: string, price = 25) => ({ id, name: id, barcodes: [id], priceRetail: price, vatRate: 20,
  unit: 'kg', isActive: true, updatedAt: '2026-01-01T00:00:00Z', priceSnapshot: 'pb1.' + id,
  priceSnapshotExpiresAt: new Date(at + 3600000).toISOString() });
const page = (id: string, over: Partial<ScopedCatalogPage> = {}): ScopedCatalogPage => ({
  contract: 'scoped-base.v1', tenantId: 't', storeId: 's', registerId: 'r', generation: 'a'.repeat(64),
  mode: 'planned', at: new Date(at).toISOString(), nextBoundary: null, items: [item(id)], cursor: null, ...over });
describe('scoped atomic catalog', () => {
  it('schedules a refresh at known boundaries and backs off failed refreshes', () => {
    const status = { count: 1, syncing: false, error: null, lastSyncAt: null, nextBoundary: new Date(at + 1000).toISOString() };
    expect(catalogRefreshDelay(status, at)).toBe(1050);
    expect(catalogRefreshDelay({ ...status, error: 'offline' }, at)).toBe(30000);
  });
  it('refreshes prices without item UpdatedAt changes and swaps an entire completed generation', async () => {
    const p = new MemoryCatalogPersistence(); let cycle = 0;
    const s = new ScopedCatalogStore(p, async cursor => {
      if (cycle === 0) return page('old');
      return cursor ? page('second') : page('new', { cursor: 'next' });
    }, () => binding, undefined, () => at);
    await s.sync(); cycle++; await s.sync();
    expect(s.findByBarcode('old')).toBeNull(); expect(s.findByBarcode('second')?.price).toBe(25);
    expect(p.load().items.map(i => i.id)).toEqual(['new', 'second']); expect(s.status().syncing).toBe(false);
  });
  it('changed generation or missing last page preserves both previous durable and visible prices', async () => {
    const p = new MemoryCatalogPersistence(); let fail = false;
    const s = new ScopedCatalogStore(p, async cursor => !fail ? page('old') : cursor
      ? page('second', { generation: 'b'.repeat(64) }) : page('new', { cursor: 'next' }), () => binding, undefined, () => at);
    await s.sync(); const saved = JSON.stringify(p.load()); fail = true; await s.sync();
    expect(JSON.stringify(p.load())).toBe(saved); expect(s.findByBarcode('old')).not.toBeNull();
    expect(s.findByBarcode('new')).toBeNull(); expect(s.status().error).toContain('змінилися');
  });
  it('full generation renewal happens even if a saved cursor exists; old p1 caches need a new scoped sync', async () => {
    const p = new MemoryCatalogPersistence(); p.applyDelta([{ id: 'old', name: 'Old', price: 1, barcodes: ['old'], vatRate: 20, unit: 'kg' }], [], new Date(at).toISOString(), null);
    const seen: (string | null)[] = [];
    const s = new ScopedCatalogStore(p, async cursor => { seen.push(cursor); return page('new'); }, () => binding, undefined, () => at);
    await s.load(); expect(s.findByBarcode('old')).toBeNull(); await s.sync(); await s.sync();
    expect(seen).toEqual([null, null]); expect(p.load().items.map(i => i.id)).toEqual(['new']);
  });
  it('restart restores scoped prices offline, but another register/store/server cannot use them', async () => {
    const p = new MemoryCatalogPersistence(); const s = new ScopedCatalogStore(p, async () => page('one'), () => binding, undefined, () => at);
    await s.sync(); const restart = new ScopedCatalogStore(p, async () => { throw Error('offline'); }, () => binding, undefined, () => at);
    await restart.load(); await restart.sync(); expect(restart.findByBarcode('one')).not.toBeNull();
    for (const b of [{ ...binding, storeId: 'other' }, { ...binding, registerId: 'other' }, { ...binding, serverUrl: 'https://other.invalid' }]) {
      const other = new ScopedCatalogStore(p, async () => page('one'), () => b, undefined, () => at);
      await other.load(); expect(other.findByBarcode('one')).toBeNull();
    }
  });
  it('a known price boundary disables new sales even while offline and without any item write', async () => {
    const p = new MemoryCatalogPersistence(); let now = at;
    const s = new ScopedCatalogStore(p, async () => page('one', { nextBoundary: new Date(at + 1000).toISOString() }), () => binding, undefined, () => now);
    await s.sync(); expect(s.findByBarcode('one')).not.toBeNull(); now += 1000;
    expect(s.findByBarcode('one')).toBeNull(); expect(s.status().error).toBeTruthy(); expect(p.load().items).toHaveLength(1);
  });
  it('clear while a page is in flight cannot resurrect a previous activation', async () => {
    const p = new MemoryCatalogPersistence(); let finish!: (p: ScopedCatalogPage) => void;
    const s = new ScopedCatalogStore(p, () => new Promise(resolve => { finish = resolve; }), () => binding, undefined, () => at);
    const pending = s.sync(); await s.clear(); finish(page('old')); await pending;
    expect(s.status().count).toBe(0); expect(p.load().items).toHaveLength(0);
  });
  it('an endless/partial pagination never becomes an accepted catalog', async () => {
    const p = new MemoryCatalogPersistence(); let n = 0;
    const s = new ScopedCatalogStore(p, async () => page('row' + n, { cursor: 'page' + n++ }), () => binding, undefined, () => at);
    await s.sync(); expect(s.status().error).toBeTruthy(); expect(p.load().items).toHaveLength(0);
  });
});
