import { consumerContentErrorMessage } from '../errors';

test('distinguishes disabled business features from a network error', () => {
  const error = { response: { status: 403, data: { error: 'Feature not enabled' } } };
  expect(consumerContentErrorMessage(error, 'network error')).toContain('ще не активував');
});

test('does not mislabel unrelated forbidden errors as a disabled feature', () => {
  expect(consumerContentErrorMessage({ response: { status: 403 } }, 'fallback')).toBe('fallback');
});

test('explains session expiry without exposing server error details', () => {
  expect(consumerContentErrorMessage({ response: { status: 401 } }, 'fallback')).toContain('Увійдіть');
  expect(consumerContentErrorMessage(null, 'fallback')).toBe('fallback');
});
