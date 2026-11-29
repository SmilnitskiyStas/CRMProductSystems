import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, Text } from 'react-native';
import { useLoyaltyUiStore } from '@/features/loyalty/store';
import { ActiveTenantProvider, useActiveTenant } from '../ActiveTenantProvider';
import { LoyaltyTenantBridge } from '../LoyaltyTenantBridge';
import { TenantMembershipCoordinator } from '../TenantMembershipCoordinator';
import { useActiveTenantStore } from '../store';
import { ACTIVE_TENANT_STORAGE_KEY } from '../storage';
import { useSwitchActiveTenant } from '../useSwitchActiveTenant';

jest.mock('@/features/auth/store', () => ({
  useAuthStore: (select: (state: { personalAccessToken: string }) => unknown) =>
    select({ personalAccessToken: 'test-token' }),
}));
jest.mock('@/features/consumer-analytics/analytics', () => ({ trackConsumerEvent: jest.fn() }));
jest.mock('@/features/loyalty/hooks/useLoyalty', () => ({
  useMemberships: () => ({
    isLoading: false,
    data: [
      { tenantId: 'a', status: 'active' },
      { tenantId: 'b', status: 'active' },
    ],
  }),
}));

function Switcher() {
  const switchTenant = useSwitchActiveTenant();
  const { activeTenantId } = useActiveTenant();
  const selectedTenantId = useLoyaltyUiStore((state) => state.selectedTenantId);
  return <>
    <Text testID="selection">{activeTenantId}/{selectedTenantId}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Select B" onPress={() => void switchTenant('b')} />
    <Pressable accessibilityRole="button" accessibilityLabel="Select A" onPress={() => void switchTenant('a')} />
  </>;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, screen: render(
    <QueryClientProvider client={client}>
      <ActiveTenantProvider>
        <LoyaltyTenantBridge />
        <TenantMembershipCoordinator />
        <Switcher />
      </ActiveTenantProvider>
    </QueryClientProvider>
  ) };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  useActiveTenantStore.setState({ activeTenantId: 'a', hydrationStatus: 'ready' });
  useLoyaltyUiStore.setState({ selectedTenantId: 'a' });
});

test('switches both tenant selections without being restored by the bridge or coordinator', async () => {
  const { client, screen: pendingScreen } = setup();
  const screen = await pendingScreen;
  client.setQueryData(['consumer-content', 'stores', 'a'], ['old-store']);
  client.setQueryData(['consumer-content', 'stores', 'b'], ['new-store']);

  await fireEvent.press(screen.getByRole('button', { name: 'Select B' }));
  await waitFor(() => expect(screen.getByTestId('selection')).toHaveTextContent('b/b'));
  expect(client.getQueryData(['consumer-content', 'stores', 'a'])).toBeUndefined();
  expect(client.getQueryData(['consumer-content', 'stores', 'b'])).toEqual(['new-store']);
  expect(JSON.parse((await AsyncStorage.getItem(ACTIVE_TENANT_STORAGE_KEY))!)).toMatchObject({ tenantId: 'b' });

  await fireEvent.press(screen.getByRole('button', { name: 'Select A' }));
  await waitFor(() => expect(screen.getByTestId('selection')).toHaveTextContent('a/a'));
  expect(JSON.parse((await AsyncStorage.getItem(ACTIVE_TENANT_STORAGE_KEY))!)).toMatchObject({ tenantId: 'a' });
});

test('keeps the requested wallet selection while previous tenant queries are cancelling', async () => {
  const { client, screen: pendingScreen } = setup();
  const screen = await pendingScreen;
  let release!: () => void;
  const cancellation = new Promise<void>((resolve) => { release = resolve; });
  jest.spyOn(client, 'cancelQueries').mockReturnValue(cancellation);

  await fireEvent.press(screen.getByRole('button', { name: 'Select B' }));
  expect(useLoyaltyUiStore.getState().selectedTenantId).toBe('b');
  expect(useActiveTenantStore.getState().activeTenantId).toBe('a');
  await act(async () => { release(); await cancellation; });
  await waitFor(() => expect(screen.getByTestId('selection')).toHaveTextContent('b/b'));
});
