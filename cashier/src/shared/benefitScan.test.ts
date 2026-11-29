import { expect, it, vi } from 'vitest';
import { routeScan } from './scanRouting';

it.each([
  ['54455', 'benefit', ['product', 'benefit']],
  ['SGBEN1.54455', 'benefit', ['benefit']],
  ['012345', 'physical', ['product', 'benefit', 'physical']],
  ['1111', 'product', ['product']],
  ['SGCUS1.customer', 'mobile', ['mobile']],
] as const)('routes %s through the matching checkout path', async (scan, outcome, calls) => {
  const handlers = {
    product: vi.fn(async (value) => value === '1111' ? 'product' : null),
    benefit: vi.fn(async (value) => value.endsWith('54455') ? 'benefit' : null),
    physical: vi.fn(async () => 'physical'),
    mobile: vi.fn(async () => 'mobile'),
    unknown: vi.fn(() => 'unknown'),
  };
  expect(await routeScan(scan, handlers)).toBe(outcome);
  const actual = Object.entries(handlers).filter(([, spy]) => spy.mock.calls.length)
    .sort(([, a], [, b]) => a.mock.invocationCallOrder[0] - b.mock.invocationCallOrder[0])
    .map(([name]) => name);
  expect(actual).toEqual(calls);
});
