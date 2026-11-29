import { personalApiClient } from '@/lib/api-client';
import { getConsumerPurchases, getConsumerReceipt } from '../api/loyaltyApi';

jest.mock('@/lib/api-client', () => ({ apiClient: {}, personalApiClient: { get: jest.fn() } }));

test('reads purchases using the consumer client with store filtering and receipt pagination', async () => {
  const response = { items: [], totalCount: 0, page: 2, pageSize: 10, totalPages: 0 };
  jest.mocked(personalApiClient.get).mockResolvedValue({ data: response });
  await expect(getConsumerPurchases('network', 'store', 2, 10)).resolves.toEqual(response);
  expect(personalApiClient.get).toHaveBeenCalledWith('/consumer/loyalty/network/purchases', {
    params: { storeId: 'store', page: 2, pageSize: 10 },
  });
});

test('omits the store filter when all stores are selected', async () => {
  jest.mocked(personalApiClient.get).mockResolvedValue({ data: { items: [] } });
  await getConsumerPurchases('network', null);
  expect(personalApiClient.get).toHaveBeenCalledWith('/consumer/loyalty/network/purchases', {
    params: { storeId: undefined, page: 1, pageSize: 50 },
  });
});

test('reads receipt details using the consumer identity and the exact network/purchase', async () => {
  jest.mocked(personalApiClient.get).mockResolvedValue({ data: { id: 'purchase', items: [] } });
  await expect(getConsumerReceipt('network', 'purchase')).resolves.toEqual({ id: 'purchase', items: [] });
  expect(personalApiClient.get).toHaveBeenCalledWith('/consumer/loyalty/network/purchases/purchase');
});
