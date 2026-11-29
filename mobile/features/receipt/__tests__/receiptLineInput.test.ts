import { receiptExpiry, receiptQuantity } from '../receiptLineInput';
test.each(['1.001', '-1', '100000000', '1e2', '', 'NaN'])('rejects a count that would be rounded or misread: %s', (value) => {
  expect(receiptQuantity(value)).toBeNull();
});
test.each([['2,25', 2.25], ['0', 0], ['99999999.99', 99999999.99]])('keeps an exact count %s', (value, expected) => {
  expect(receiptQuantity(String(value))).toBe(expected);
});
test.each(['2026-02-29', '2026-04-31', '26-01-01', ''])('rejects an invalid expiry %s', (value) => {
  expect(receiptExpiry(value)).toBeNull();
});
test('accepts a leap-day without timezone conversion', () => expect(receiptExpiry('2028-02-29')).toBe('2028-02-29'));
