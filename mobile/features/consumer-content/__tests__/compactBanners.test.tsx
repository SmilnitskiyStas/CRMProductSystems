import { act, fireEvent, render } from '@testing-library/react-native';
import { createMockMobileConfig } from '@/features/mobile-config/mock';
import { createRetailThemeTokens } from '@/features/theme/tokens';
import { CompactBannerCard, COMPACT_BANNER_IMAGE_HEIGHT } from '../components/CompactBannerCard';
import { BannerCarouselBlock, HeroBannerBlock } from '@/features/server-driven-ui/blocks/CoreBlocks';

const mockPush = jest.fn();
const mockTheme = createRetailThemeTokens(createMockMobileConfig('tenant-a').theme);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/features/theme/RetailThemeProvider', () => ({ useRetailTheme: () => mockTheme }));

test('compact card limits its image height and title to two lines', async () => {
  const open = jest.fn();
  const screen = await render(<CompactBannerCard title="Банер" imageUrl="https://example.com/banner.jpg" onPress={open} />);
  expect(screen.getByTestId('remote-image').props.style.height).toBe(COMPACT_BANNER_IMAGE_HEIGHT);
  expect(screen.getByText('Банер').props.numberOfLines).toBe(2);
  await fireEvent.press(screen.getByRole('button', { name: 'Відкрити банер: Банер' }));
  expect(open).toHaveBeenCalledTimes(1);
});

test('a missing image and a failed image retain a compact clickable placeholder', async () => {
  const screen = await render(<CompactBannerCard title="Банер" imageUrl="https://example.com/banner.jpg" onPress={jest.fn()} />);
  await act(async () => { screen.getByTestId('remote-image').props.onError(); });
  expect(screen.getByTestId('image-placeholder').props.style.height).toBe(COMPACT_BANNER_IMAGE_HEIGHT);
  expect(screen.getByRole('button', { name: 'Відкрити банер: Банер' })).toBeOnTheScreen();
});

test('builder banner hides long text until tapped and closes back to the compact card', async () => {
  const subtitle = 'Докладний опис банера.\n'.repeat(30);
  const screen = await render(<HeroBannerBlock block={{ id: 'hero', type: 'heroBanner', props: {
    title: 'Пропозиція', subtitle, eyebrow: 'Важливо', ctaLabel: 'Детальніше', ctaLink: 'https://example.com', heightPx: 600,
  } }} />);
  expect(screen.queryByText(subtitle)).toBeNull();
  expect(screen.queryByText('Важливо')).toBeNull();
  expect(screen.queryByText('Детальніше')).toBeNull();
  expect(screen.getByTestId('block-hero').props.style.minHeight).toBeUndefined();
  await fireEvent.press(screen.getByRole('button', { name: 'Відкрити банер: Пропозиція' }));
  expect(screen.getByText(subtitle)).toBeOnTheScreen();
  expect(screen.getByText('Важливо')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Детальніше' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Закрити деталі банера' }));
  expect(screen.queryByText(subtitle)).toBeNull();
});

test('carousel shows only the title and opens the existing banner detail route', async () => {
  const screen = await render(<BannerCarouselBlock block={{ id: 'banners', type: 'bannerCarousel', props: {
    items: [{ id: 'banner-1', title: 'Акція', subtitle: 'Повний опис на іншому екрані' }], cardWidthPx: 300,
  } }} />);
  expect(screen.queryByText('Повний опис на іншому екрані')).toBeNull();
  expect(screen.getByTestId('banner-card-banner-1').props.style.width).toBe(300);
  await fireEvent.press(screen.getByRole('button', { name: 'Відкрити банер: Акція' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/(personal)/news/[id]', params: { id: 'banner-1' } });
});
