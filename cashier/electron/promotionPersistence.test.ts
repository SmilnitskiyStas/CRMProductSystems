import { describe, expect, it } from 'vitest';
import { SqliteKv, SqlitePromotionsPersistence, type Db } from './sqlite';
import type { StoredPromotions } from './promotions';

// Exercise the production adapter without loading a native Electron ABI into the Node test runner.
function database() {
  let values = new Map<string, string | null>();
  let failKey: string | null = null;
  const db = {
    prepare: () => ({
      get: (key: string) => ({ value: values.get(key) ?? null }),
      run: (key: string, value: string | null) => {
        if (key === failKey) throw Error('synthetic disk failure');
        values.set(key, value);
      },
    }),
    transaction: (work: () => void) => () => {
      const old = new Map(values);
      try { work(); } catch (e) { values = old; throw e; }
    },
  } as unknown as Db;
  const kv = new SqliteKv(db);
  return { kv, fail: (key: string | null) => { failKey = key; } };
}

const original: StoredPromotions = { rules: [], etag: 'original', fetchedAt: 'now', storeTimeZone: null,
  promotionSnapshot: 'pr1.original', promotionSnapshotExpiresAt: '2026-11-10T00:00:00Z' };

describe('production SQLite promotions adapter', () => {
  it('persists the entire source and its proof together across adapter recreation', () => {
    const { kv } = database();
    new SqlitePromotionsPersistence(kv).save(original);
    expect(new SqlitePromotionsPersistence(kv).load()).toEqual(original);
    expect(kv.get('promotions.rules')).toBeNull();
    new SqlitePromotionsPersistence(kv).clear();
    expect(new SqlitePromotionsPersistence(kv).load()).toBeNull();
  });

  it('reads an old cache without inventing proof and removes it atomically on upgrade', () => {
    const { kv } = database();
    kv.set('promotions.rules', '[]'); kv.set('promotions.etag', 'legacy');
    const p = new SqlitePromotionsPersistence(kv);
    expect(p.load()).toMatchObject({ rules: [], etag: 'legacy' });
    expect(p.load()?.promotionSnapshot).toBeUndefined();
    p.save(original); expect(p.load()).toEqual(original);
    expect(kv.get('promotions.etag')).toBeNull();
  });

  it('rolls back the entire replacement if any write fails', () => {
    const { kv, fail } = database(); const p = new SqlitePromotionsPersistence(kv);
    p.save(original); fail('promotions.etag');
    expect(() => p.save({ ...original, etag: 'changed', promotionSnapshot: 'pr1.changed' })).toThrow();
    expect(p.load()).toEqual(original);
    expect(() => p.clear()).toThrow(); expect(p.load()).toEqual(original);
  });
});
