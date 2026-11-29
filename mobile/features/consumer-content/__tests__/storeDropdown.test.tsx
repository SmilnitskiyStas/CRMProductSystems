import { act, fireEvent, render } from '@testing-library/react-native';
import { createMockMobileConfig } from '@/features/mobile-config/mock';
import { createRetailThemeTokens } from '@/features/theme/tokens';
import { StoreListBlock } from '@/features/server-driven-ui/blocks/CoreBlocks';

const mockTheme = createRetailThemeTokens(createMockMobileConfig('tenant-a').theme);
const mockRefetch = jest.fn().mockResolvedValue({});
const mockMutate = jest.fn().mockResolvedValue({});
const mockMembership = { tenantId: 'tenant-a', preferredStoreId: 'store-a', preferredStoreName: 'Магазин А' };
const mockMutation = { mutateAsync: mockMutate, isPending: false };

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/features/theme/RetailThemeProvider', () => ({ useRetailTheme: () => mockTheme }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
}));
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'), useQueryClient: () => ({ refetchQueries: mockRefetch }),
}));
jest.mock('@/features/auth/store', () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ personalAccessToken: 'test-token' }) }));
jest.mock('@/features/consumer-content/hooks', () => ({
  useSelectedConsumerContext: () => ({ membership: mockMembership, membershipsQuery: { refetch: mockRefetch } }),
}));
jest.mock('@/features/loyalty/hooks/useLoyalty', () => ({ useSetPreferredStore: () => mockMutation }));

const block = { id: 'stores', type: 'storeList', props: { items: [
  { id: 'store-a', name: 'Магазин А', address: 'Адреса А' },
  { id: 'store-b', name: 'Магазин Б', address: 'Довга адреса магазину Б' },
] } };

beforeEach(() => { mockMutation.isPending = false; mockMutate.mockResolvedValue({}); });

test('outside tap closes the dropdown without selecting a store', async () => {
  const screen = await render(<StoreListBlock block={block} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Відкрити список магазинів' }));
  expect(screen.getByTestId('store-list-dropdown')).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText('Закрити список магазинів натисканням поза вікном'));
  expect(screen.queryByTestId('store-list-dropdown')).toBeNull();
  expect(mockMutate).not.toHaveBeenCalled();
});

test('Android Back closes the dropdown without leaving the page', async () => {
  const screen = await render(<StoreListBlock block={block} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Відкрити список магазинів' }));
  await fireEvent(screen.getByTestId('store-list-modal'), 'requestClose');
  expect(screen.queryByTestId('store-list-dropdown')).toBeNull();
  expect(mockMutate).not.toHaveBeenCalled();
});

test('compact list caps height, keeps addresses to one line and preserves store selection', async () => {
  const screen = await render(<StoreListBlock block={block} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Відкрити список магазинів' }));
  expect(screen.getByTestId('store-list-dropdown').props.style.maxHeight).toBeLessThanOrEqual(280);
  expect(screen.getByText('Довга адреса магазину Б').props.numberOfLines).toBe(1);
  const select = screen.getByRole('button', { name: 'Обрати магазин Магазин Б' });
  expect(select.props.style.minHeight).toBe(48);
  await act(async () => { await fireEvent.press(select); });
  expect(mockMutate).toHaveBeenCalledWith({ tenantId: 'tenant-a', storeId: 'store-b' });
  expect(screen.queryByTestId('store-list-dropdown')).toBeNull();
});

test('failed selection keeps the dropdown available and outside dismissal still works', async () => {
  mockMutate.mockRejectedValue(new Error('offline'));
  const screen = await render(<StoreListBlock block={block} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Відкрити список магазинів' }));
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Обрати магазин Магазин Б' })); });
  expect(screen.getByTestId('store-list-dropdown')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('store-list-backdrop'));
  expect(screen.queryByTestId('store-list-dropdown')).toBeNull();
});
