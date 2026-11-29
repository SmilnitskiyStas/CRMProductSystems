import type { CatalogItem, CatalogStatus } from '@shared/types';
import type { CatalogPersistence, CatalogStore, SyncCatalogItemWire } from './catalogStore';

export interface CatalogBinding { serverUrl: string; storeId: string; registerId: string }
export interface ScopedCatalogPage {
  contract: 'scoped-base.v1'; tenantId: string; storeId: string; registerId: string;
  generation: string; mode: 'planned' | 'legacy'; at: string; nextBoundary: string | null;
  items: SyncCatalogItemWire[]; cursor: string | null;
}
export interface ScopedCatalogContext extends Omit<ScopedCatalogPage, 'items' | 'cursor'> {
  binding: string; expiresAt: string;
}
const bindingKey = (b: CatalogBinding | null) => b ? JSON.stringify([b.serverUrl, b.storeId, b.registerId]) : '';
export function catalogRefreshDelay(status: CatalogStatus, now: number): number {
  const boundary = status.nextBoundary ? Date.parse(status.nextBoundary) : NaN;
  return status.error ? 30000 : Number.isFinite(boundary) ? Math.max(1000, Math.min(300000, boundary - now + 50)) : 300000;
}

/** Full generation swap: failed or changed pagination never alters the durable/visible cache. */
export class ScopedCatalogStore implements CatalogStore {
  private items = new Map<string, CatalogItem>();
  private context: ScopedCatalogContext | null = null;
  private pending: Promise<CatalogStatus> | null = null;
  private error: string | null = null;
  private lastSyncAt: string | null = null;
  private epoch = 0;
  constructor(private readonly persistence: CatalogPersistence,
    private readonly fetchPage: (cursor: string | null) => Promise<ScopedCatalogPage>,
    private readonly binding: () => CatalogBinding | null, private readonly change?: (s: CatalogStatus) => void,
    private readonly now: () => number = Date.now) {}
  async load(): Promise<void> {
    try {
      const saved = this.persistence.load();
      if (saved.scoped?.contract !== 'scoped-base.v1' || saved.scoped.binding !== bindingKey(this.binding())) return;
      this.context = saved.scoped; this.lastSyncAt = saved.lastSyncAt;
      this.items = new Map(saved.items.map(i => [i.id, i]));
    } catch { this.error = 'Оновіть каталог каси.'; }
  }
  private valid(): boolean {
    return !!this.context && this.context.binding === bindingKey(this.binding())
      && Date.parse(this.context.expiresAt) > this.now()
      && (!this.context.nextBoundary || Date.parse(this.context.nextBoundary) > this.now());
  }
  sync(): Promise<CatalogStatus> {
    if (this.pending) return this.pending;
    this.pending = this.pull().then(() => { this.pending = null; const status = this.status(); this.change?.(status); return status; });
    this.change?.(this.status()); return this.pending;
  }
  private async pull(): Promise<CatalogStatus> {
    const epoch = this.epoch; const binding = this.binding(); const key = bindingKey(binding);
    try {
      if (!binding) throw new Error('Активуйте касу перед оновленням цін.');
      const staged = new Map<string, CatalogItem>(); const seen = new Set<string>(); const cursors = new Set<string>();
      let context: ScopedCatalogContext | null = null; let cursor: string | null = null; let complete = false;
      let expiry = Infinity;
      for (let page = 0; page < 250; page++) {
        const r = await this.fetchPage(cursor);
        if (r.contract !== 'scoped-base.v1' || r.registerId !== binding.registerId || r.storeId !== binding.storeId
          || !r.tenantId || !/^[0-9a-f]{64}$/.test(r.generation) || !['legacy', 'planned'].includes(r.mode)
          || !Number.isFinite(Date.parse(r.at)) || !Array.isArray(r.items) || r.items.length > 100
          || r.nextBoundary !== null && !Number.isFinite(Date.parse(r.nextBoundary))) throw new Error('Некоректна область каталогу.');
        if (context && (context.generation !== r.generation || context.tenantId !== r.tenantId || context.at !== r.at
          || context.mode !== r.mode || context.nextBoundary !== r.nextBoundary)) throw new Error('Ціни змінилися під час завантаження. Повторіть оновлення.');
        context ??= { contract: r.contract, tenantId: r.tenantId, storeId: r.storeId, registerId: r.registerId,
          generation: r.generation, mode: r.mode, at: r.at, nextBoundary: r.nextBoundary, binding: key, expiresAt: '' };
        for (const w of r.items) {
          if (seen.has(w.id)) throw new Error('Повтор позиції каталогу.'); seen.add(w.id);
          if (!w.isActive) continue;
          if (w.priceSnapshot && (!w.priceSnapshot.startsWith('pb1.') || !w.priceSnapshotExpiresAt
            || !Number.isFinite(Date.parse(w.priceSnapshotExpiresAt)))) throw new Error('Непідтверджена версія ціни.');
          if (w.priceSnapshotExpiresAt) expiry = Math.min(expiry, Date.parse(w.priceSnapshotExpiresAt));
          staged.set(w.id, { id: w.id, name: w.name, barcodes: w.barcodes, price: w.priceRetail, vatRate: w.vatRate,
            unit: w.unit, categoryId: w.categoryId ?? null, priceSnapshot: w.priceSnapshot ?? null,
            priceSnapshotExpiresAt: w.priceSnapshotExpiresAt ?? null });
        }
        if (r.cursor === null) { complete = true; break; }
        if (typeof r.cursor !== 'string' || !r.cursor || cursors.has(r.cursor)) throw new Error('Некоректна сторінка каталогу.');
        cursors.add(r.cursor); cursor = r.cursor;
      }
      if (!complete || !context) throw new Error('Каталог завантажено не повністю.');
      context.expiresAt = new Date(Number.isFinite(expiry) ? expiry : Date.parse(context.at) + 14 * 86400000).toISOString();
      if (Date.parse(context.expiresAt) <= this.now() || context.nextBoundary && Date.parse(context.nextBoundary) <= this.now())
        throw new Error('Період ціни завершився. Оновіть каталог.');
      if (epoch !== this.epoch || key !== bindingKey(this.binding())) throw new Error('Касу змінено під час оновлення.');
      const synced = new Date(this.now()).toISOString();
      this.persistence.applyDelta([...staged.values()], this.persistence.load().items.filter(i => !staged.has(i.id)).map(i => i.id), null, synced, context);
      this.items = staged; this.context = context; this.lastSyncAt = synced; this.error = null;
    } catch (e) { if (epoch === this.epoch) this.error = (e as Error).message; }
    return this.status();
  }
  findByBarcode(barcode: string): CatalogItem | null {
    return this.valid() ? [...this.items.values()].find(i => i.barcodes.includes(barcode.trim())) ?? null : null;
  }
  search(query: string, limit = 30): CatalogItem[] {
    const q = query.trim().toLowerCase();
    return this.valid() && q ? [...this.items.values()].filter(i => i.name.toLowerCase().includes(q) || i.barcodes.some(b => b.startsWith(q))).slice(0, limit) : [];
  }
  status(): CatalogStatus {
    return { count: this.items.size, syncing: this.pending !== null, lastSyncAt: this.lastSyncAt,
      nextBoundary: this.context?.nextBoundary ?? null,
      error: this.error ?? (this.valid() ? null : 'Потрібне оновлення підтверджених цін каси.') };
  }
  async clear(): Promise<void> {
    this.epoch++; this.items.clear(); this.context = null; this.lastSyncAt = null; this.error = null; this.persistence.clear();
  }
}
