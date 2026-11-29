import { describe, expect, it, vi } from 'vitest';
import { addItem, priceCart } from './cart';
import type { PromotionRule } from './promotions/engine';
import { routeScan } from './scanRouting';
import { ScanDetector } from './scanBuffer';
import { isAcceptableCheckoutCode } from './cameraScan';
import type { CatalogItem } from './types';

const item: CatalogItem = { id: 'a', name: 'Milk', barcodes: ['1'], price: 100, vatRate: 20, unit: 'pcs', categoryId: 'c1' };
const memberRule = (kind: string, extra: Record<string, unknown> = {}): PromotionRule => ({
  id: '00000000-0000-0000-0000-000000000101',
  versionId: '00000000-0000-0000-0000-000000000201',
  name: 'Для своїх',
  createdAt: '2026-01-01T00:00:00Z',
  definition: { type: 'percent_off', targets: { itemIds: ['a'] }, audience: { kind, ...extra }, params: { percent: 20 } },
});
const ctx = { storeId: 's1', at: '2026-10-21T10:00:00Z' };

describe('cart priced with a loyalty member', () => {
  const cart = addItem([], item, '1', 2);

  it('keeps tier pricing on a line that only qualifies a different item for a bundle offer', () => {
    const bundle = memberRule('all');
    bundle.definition = {
      type: 'buy_n_get_m', targets: { categoryIds: ['c1'] },
      params: { buyQty: 1, getQty: 1, getPrice: 0.01, matchMode: 'across_set' },
    };
    const first = addItem([], item, '1');
    const basket = addItem(first, { ...item, id: 'other', barcodes: ['2'] }, '2');
    const result = priceCart(basket, [bundle], { ...ctx, membership: { id: 'm', tierId: 't', tierPercent: 20 } },
      { discountPercent: 10 });
    expect(result).toMatchObject({ total: 80.01, benefitDiscountAmount: 0, lines: [
      { total: 80, labels: [] }, { total: 0.01, labels: ['Для своїх'] },
    ] });
  });

  it('a loyalty_member rule fires only when a member is attached', () => {
    expect(priceCart(cart, [memberRule('loyalty_member')], ctx).total).toBe(200);
    const withMember = priceCart(cart, [memberRule('loyalty_member')], { ...ctx, membership: { id: 'm', tierId: null, tierPercent: 0 } });
    expect(withMember.total).toBe(160);
    expect(withMember.lines[0].labels).toEqual(['Для своїх']);
    expect(withMember.savings).toBe(40);
  });

  it('loyalty_tier rules need the listed tier', () => {
    const r = memberRule('loyalty_tier', { tierIds: ['tier-gold'] });
    expect(priceCart(cart, [r], { ...ctx, membership: { id: 'm', tierId: 'tier-silver', tierPercent: 0 } }).total).toBe(200);
    expect(priceCart(cart, [r], { ...ctx, membership: { id: 'm', tierId: 'tier-gold', tierPercent: 0 } }).total).toBe(160);
  });

  it('the tier discount competes with promotions: the better price wins, a tier price carries no rule label', () => {
    const rule = memberRule('all'); // 20% for everyone
    const tier25 = priceCart(cart, [rule], { ...ctx, membership: { id: 'm', tierId: 't', tierPercent: 25 } });
    expect(tier25.total).toBe(150);
    expect(tier25.lines[0].labels).toEqual([]);
    const tier5 = priceCart(cart, [rule], { ...ctx, membership: { id: 'm', tierId: 't', tierPercent: 5 } });
    expect(tier5.total).toBe(160);
    expect(tier5.lines[0].labels).toEqual(['Для своїх']);
  });

  it('tier only (no rules): discount off the regular price, shown through the same savings figure', () => {
    const p = priceCart(cart, [], { ...ctx, membership: { id: 'm', tierId: 't', tierPercent: 10 } });
    expect(p.total).toBe(180);
    expect(p.savings).toBe(20);
  });
});

describe('automatic scan routing', () => {
  const handlers = () => ({
    product: vi.fn(async (code: string) => code === '4823117506458' ? 'product' : null),
    mobile: vi.fn(async () => 'mobile'),
    physical: vi.fn(async () => 'physical'),
    unknown: vi.fn(() => 'unknown'),
  });

  it.each(['SGCUS1.test.123456', 'SGLOY1.test.123456'])('routes the mobile payload %s directly', async (code) => {
    const h = handlers();
    expect(await routeScan(` ${code} `, h)).toBe('mobile');
    expect(h.mobile).toHaveBeenCalledWith(code);
    expect(h.product).not.toHaveBeenCalled();
    expect(h.physical).not.toHaveBeenCalled();
  });

  it('prioritizes an exact product match without calling either loyalty endpoint', async () => {
    const h = handlers();
    expect(await routeScan('4823117506458', h)).toBe('product');
    expect(h.mobile).not.toHaveBeenCalled();
    expect(h.physical).not.toHaveBeenCalled();
  });

  it.each(['000054455', 'Ab-12345'])('looks up a catalog miss as a physical card without changing %s', async (code) => {
    const h = handlers();
    expect(await routeScan(code, h)).toBe('physical');
    expect(h.product).toHaveBeenCalledWith(code);
    expect(h.physical).toHaveBeenCalledWith(code);
    expect(h.mobile).not.toHaveBeenCalled();
  });

  it('does not send unrelated QR URLs to loyalty lookup', async () => {
    const h = handlers();
    expect(await routeScan('https://example.test/customer', h)).toBe('unknown');
    expect(h.mobile).not.toHaveBeenCalled();
    expect(h.physical).not.toHaveBeenCalled();
  });
});

describe('long QR payloads', () => {
  it('the wedge detector reports a long (150 char) payload typed fast ending with Enter as one scan', () => {
    const payload = 'loyalty:v1:' + 'AbC123-_.:/'.repeat(14);
    const d = new ScanDetector();
    let t = 1000;
    for (const ch of payload) d.feed(ch, (t += 4));
    expect(d.feed('Enter', t + 4)).toEqual({ type: 'scan', code: payload });
  });

  it('the checkout camera accepts loyalty QR and physical barcode payloads without changing mode', () => {
    expect(isAcceptableCheckoutCode('SGCUS1.624401a8-c289-43f7-8b65-3b9401db29c1.123456')).toBe(true);
    expect(isAcceptableCheckoutCode('000054455')).toBe(true);
    expect(isAcceptableCheckoutCode('https://example.test/' + 'x'.repeat(50))).toBe(false);
    expect(isAcceptableCheckoutCode('ab')).toBe(false);
    expect(isAcceptableCheckoutCode('SGCUS1.abcd\u0007efg')).toBe(false);
  });
});
