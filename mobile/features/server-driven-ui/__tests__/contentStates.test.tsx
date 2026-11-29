import { fireEvent, render } from '@testing-library/react-native';
import { createMockMobileConfig } from '@/features/mobile-config/mock';
import { PageRenderer } from '../PageRenderer';

const mockConfig = createMockMobileConfig('tenant-a');
const mockRefetch = jest.fn().mockResolvedValue({});
const query = () => ({ data: undefined as unknown, error: null as unknown, isLoading: false, isError: false, refetch: mockRefetch });
let mockCatalog = query();
let mockCurated = query();
let mockPromotions = query();
let mockCampaigns = query();
let mockContext: { tenantId: string; storeId: string } | null;

jest.mock('@/features/mobile-config/MobileConfigProvider', () => ({ useMobileConfig: () => ({ config: mockConfig }) }));
jest.mock('@/features/auth/store', () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ personalAccessToken: 'test-token' }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/features/loyalty/hooks/useLoyalty', () => ({ useAvailableNetworks: () => ({ data: [] }) }));
jest.mock('@/features/consumer-content/hooks', () => ({
  useSelectedConsumerContext: () => ({ context: mockContext, membership: null, membershipsQuery: { isLoading: false, data: [] } }),
  useConsumerBanners: () => ({ data: [] }),
  useConsumerPromotions: () => mockPromotions,
  useConsumerPromotionCampaigns: () => mockCampaigns,
  useConsumerCatalog: () => mockCatalog,
  useConsumerCatalogByIds: () => mockCurated,
}));
jest.mock('../coreRegistry', () => ({ componentRegistry: {} }));
jest.mock('../BlockRenderer', () => ({ BlockRenderer: ({ block }: { block: { type: string } }) => {
  const React = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return React.createElement(Text, null, `block:${block.type}`);
} }));

beforeEach(() => {
  mockContext = { tenantId: 'tenant-a', storeId: 'store-a' };
  mockCatalog = query(); mockCurated = query(); mockPromotions = query(); mockCampaigns = query();
  mockConfig.pages.catalog = { blocks: [{ id: 'products', type: 'productGrid', props: { title: 'Товари' } }] };
  mockConfig.pages.promotions = { blocks: [{ id: 'promos', type: 'promotionGrid', props: {} }] };
});

test('configured catalog shows the disabled-feature reason instead of a blank title', async () => {
  mockCatalog.isError = true;
  mockCatalog.error = { response: { status: 403, data: { error: 'Feature not enabled' } } };
  const screen = await render(<PageRenderer pageKey="catalog" />);
  expect(screen.getByText(/Магазин ще не активував/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Спробувати ще раз' }));
  expect(mockRefetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('block:productGrid')).toBeNull();
});

test('empty configured catalog has an explanatory empty state', async () => {
  mockCatalog.data = { items: [] };
  const screen = await render(<PageRenderer pageKey="catalog" />);
  expect(screen.getByText(/поки немає доступних товарів/)).toBeOnTheScreen();
});

test('catalog requests a store selection when no consumer context exists', async () => {
  mockContext = null;
  const screen = await render(<PageRenderer pageKey="catalog" />);
  expect(screen.getByText('Оберіть мережу та магазин, щоб побачити товари.')).toBeOnTheScreen();
});

test('loading catalog does not prematurely report that there are no products', async () => {
  mockCatalog.isLoading = true;
  const screen = await render(<PageRenderer pageKey="catalog" />);
  expect(screen.queryByText(/поки немає доступних товарів/)).toBeNull();
});

test('renders available curated products even if the default catalog page is empty', async () => {
  mockCatalog.data = { items: [] };
  mockCurated.data = [{ id: 'p1', name: 'Товар', priceRetail: 15, unit: 'шт' }];
  mockConfig.features.catalog = true;
  const screen = await render(<PageRenderer pageKey="catalog" />);
  expect(screen.getByText('block:productGrid')).toBeOnTheScreen();
});

test('configured promotions explain a disabled feature instead of a generic network failure', async () => {
  mockPromotions.isError = true;
  mockPromotions.error = { response: { status: 403, data: { error: 'Feature not enabled' } } };
  const screen = await render(<PageRenderer pageKey="promotions" />);
  expect(screen.getByText(/Магазин ще не активував/)).toBeOnTheScreen();
});
