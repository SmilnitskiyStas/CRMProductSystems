import { useEffect, useRef, useState } from 'react';
import { Image, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ImageStyle, type StyleProp } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CompactBannerCard } from '@/features/consumer-content/components/CompactBannerCard';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useSelectedConsumerContext } from '@/features/consumer-content/hooks';
import { useSetPreferredStore } from '@/features/loyalty/hooks/useLoyalty';
import { useAuthStore } from '@/features/auth/store';
import type { BlockComponentProps } from '../types';
import { useRetailTheme } from '@/features/theme/RetailThemeProvider';
import type {
  BannerCarouselProps,
  HeroBannerProps,
  LoyaltyBalanceProps,
  LoyaltyCardProps,
  NewsListProps,
  ProductCollectionProps,
  ProductItem,
  PromotionCollectionProps,
  PromotionItem,
  QuickActionsProps,
  SectionHeaderProps,
  StoreListProps,
} from './types';

function money(value: number): string {
  return value.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function SafeRemoteImage({ imageUrl, style }: { imageUrl?: string; style: StyleProp<ImageStyle> }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [imageUrl]);
  if (!imageUrl || failed) return null;
  return <Image testID="remote-image" source={{ uri: imageUrl }} resizeMode="cover" style={style} onError={() => setFailed(true)} />;
}

function ImageOrPlaceholder({ imageUrl, height = 120 }: { imageUrl?: string; height?: number }) {
  const theme = useRetailTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [imageUrl]);
  if (!imageUrl || failed) return <View testID="image-placeholder" style={{ width: '100%', height, backgroundColor: theme.colors.border }} />;
  return <Image testID="remote-image" source={{ uri: imageUrl }} resizeMode="cover" style={{ width: '100%', height }} onError={() => setFailed(true)} />;
}

export function HeroBannerBlock({ block }: BlockComponentProps<HeroBannerProps>) {
  const theme = useRetailTheme();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { title, subtitle, imageUrl, eyebrow, ctaLabel, ctaLink } = block.props;
  return (
    <>
      <CompactBannerCard testID={`block-${block.id}`} title={title} imageUrl={imageUrl} onPress={() => setDetailsOpen(true)} style={{ marginBottom: theme.spacing.md }} />
      {detailsOpen ? <Modal visible animationType="slide" onRequestClose={() => setDetailsOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16 }}>
            <Text style={{ flex: 1, color: theme.colors.textPrimary, fontSize: 20, fontWeight: '700' }}>Деталі банера</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Закрити деталі банера" onPress={() => setDetailsOpen(false)} style={{ padding: 12 }}>
              <Ionicons name="close" size={24} color={theme.colors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
            <SafeRemoteImage imageUrl={imageUrl} style={{ width: '100%', height: 220, borderRadius: theme.radius.card }} />
            {eyebrow ? <Text style={{ color: theme.colors.textSecondary, marginTop: 16 }}>{eyebrow}</Text> : null}
            <Text style={{ color: theme.colors.textPrimary, fontSize: 24, fontWeight: '800', marginTop: 12 }}>{title}</Text>
            {subtitle ? <Text style={{ color: theme.colors.textPrimary, fontSize: 16, lineHeight: 24, marginTop: 12 }}>{subtitle}</Text> : null}
            {ctaLabel && ctaLink ? <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(ctaLink)} style={{ marginTop: 20, borderRadius: theme.radius.button, backgroundColor: theme.colors.primary, padding: 16 }}><Text style={{ color: theme.colors.onPrimary, fontWeight: '700', textAlign: 'center' }}>{ctaLabel}</Text></Pressable> : null}
          </ScrollView>
        </SafeAreaView>
      </Modal> : null}
    </>
  );
}

export function BannerCarouselBlock({ block }: BlockComponentProps<BannerCarouselProps>) {
  const theme = useRetailTheme();
  const router = useRouter();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: theme.spacing.md }}>
      {block.props.items.map((item) => (
        <CompactBannerCard key={item.id} testID={`banner-card-${item.id}`} title={item.title} imageUrl={item.imageUrl}
          onPress={() => router.push({ pathname: '/(personal)/news/[id]', params: { id: item.id } })}
          style={{ width: block.props.cardWidthPx ?? 280, marginRight: theme.spacing.sm }} />
      ))}
    </ScrollView>
  );
}

export function LoyaltyCardBlock({ block }: BlockComponentProps<LoyaltyCardProps>) {
  const theme = useRetailTheme();
  const { title = 'Картка покупця', balance, cardNumber, tier } = block.props;
  return (
    <View style={{ marginBottom: theme.spacing.md, borderRadius: theme.radius.card, padding: theme.spacing.lg, backgroundColor: theme.colors.primary }}>
      <Text style={{ color: theme.colors.onPrimary, fontSize: 13 }}>{title}</Text>
      <Text style={{ color: theme.colors.onPrimary, fontSize: 32, fontWeight: '800', marginTop: 8 }}>{money(balance)}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: theme.spacing.lg }}>
        <Text style={{ color: theme.colors.onPrimary }}>{cardNumber ?? '•••• ••••'}</Text>
        {tier ? <Text style={{ color: theme.colors.onPrimary, fontWeight: '700' }}>{tier}</Text> : null}
      </View>
    </View>
  );
}

export function LoyaltyBalanceBlock({ block }: BlockComponentProps<LoyaltyBalanceProps>) {
  const theme = useRetailTheme();
  return (
    <View style={{ marginBottom: theme.spacing.md, borderRadius: theme.radius.card, padding: theme.spacing.md, backgroundColor: theme.colors.surface }}>
      <Text style={{ color: theme.colors.textSecondary }}>{block.props.label ?? 'Бонусний баланс'}</Text>
      <Text style={{ color: theme.colors.textPrimary, fontSize: 25, fontWeight: '800', marginTop: 4 }}>
        {money(block.props.balance)} {block.props.unit ?? 'бонусів'}
      </Text>
    </View>
  );
}

function PromotionCard({ item, width }: { item: PromotionItem; width: number | `${number}%` }) {
  const theme = useRetailTheme();
  return (
    <View testID={`promotion-card-${item.id}`} style={{ width, overflow: 'hidden', borderRadius: theme.radius.card, backgroundColor: theme.colors.surface }}>
      <ImageOrPlaceholder imageUrl={item.imageUrl} />
      <View style={{ padding: theme.spacing.md }}>
        {item.badge ? <Text style={{ color: theme.colors.primary, fontSize: 11, fontWeight: '800' }}>{item.badge}</Text> : null}
        <Text style={{ color: theme.colors.textPrimary, fontWeight: '700', marginTop: 3 }}>{item.title}</Text>
        {item.subtitle ? <Text style={{ color: theme.colors.textSecondary, fontSize: 12, marginTop: 4 }}>{item.subtitle}</Text> : null}
      </View>
    </View>
  );
}

export function PromotionCarouselBlock({ block }: BlockComponentProps<PromotionCollectionProps>) {
  const theme = useRetailTheme();
  return (
    <View style={{ marginBottom: theme.spacing.md }}>
      {block.props.title ? <Text style={{ color: theme.colors.textPrimary, fontSize: 20, fontWeight: '800', marginBottom: theme.spacing.sm }}>{block.props.title}</Text> : null}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: theme.spacing.md }} contentContainerStyle={{ gap: theme.spacing.sm }}>
      {block.props.items.map((item) => <PromotionCard key={item.id} item={item} width={block.props.cardWidthPx ?? 210} />)}
    </ScrollView>
    </View>
  );
}

export function PromotionGridBlock({ block }: BlockComponentProps<PromotionCollectionProps>) {
  const theme = useRetailTheme();
  const width = block.props.columns === 4 ? '23%' : block.props.columns === 3 ? '31%' : '48%';
  return (
    <View style={{ marginBottom: theme.spacing.md }}>
      {block.props.title ? <Text style={{ color: theme.colors.textPrimary, fontSize: 20, fontWeight: '800', marginBottom: theme.spacing.sm }}>{block.props.title}</Text> : null}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
      {block.props.items.map((item) => <PromotionCard key={item.id} item={item} width={width} />)}
    </View>
    </View>
  );
}

function ProductCard({ item, width }: { item: ProductItem; width: number | `${number}%` }) {
  const theme = useRetailTheme();
  return (
    <View testID={`product-card-${item.id}`} style={{ width, overflow: 'hidden', borderRadius: theme.radius.card, backgroundColor: theme.colors.surface }}>
      <ImageOrPlaceholder imageUrl={item.imageUrl} />
      <View style={{ padding: theme.spacing.md }}>
        <Text numberOfLines={2} style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>{item.name}</Text>
        <Text style={{ color: theme.colors.primary, fontSize: 17, fontWeight: '800', marginTop: 7 }}>{money(item.price)} ₴</Text>
        {item.oldPrice !== undefined ? <Text style={{ color: theme.colors.textSecondary, fontSize: 12, textDecorationLine: 'line-through' }}>{money(item.oldPrice)} ₴</Text> : null}
        {item.unit ? <Text style={{ color: theme.colors.textSecondary, fontSize: 11, marginTop: 2 }}>{item.unit}</Text> : null}
      </View>
    </View>
  );
}

export function ProductCarouselBlock({ block }: BlockComponentProps<ProductCollectionProps>) {
  const theme = useRetailTheme();
  return (
    <View style={{ marginBottom: theme.spacing.md }}>
      {block.props.title ? <Text style={{ color: theme.colors.textPrimary, fontSize: 20, fontWeight: '800', marginBottom: theme.spacing.sm }}>{block.props.title}</Text> : null}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: theme.spacing.md }} contentContainerStyle={{ gap: theme.spacing.sm }}>
      {block.props.items.map((item) => <ProductCard key={item.id} item={item} width={block.props.cardWidthPx ?? 170} />)}
    </ScrollView>
    </View>
  );
}

export function ProductGridBlock({ block }: BlockComponentProps<ProductCollectionProps>) {
  const theme = useRetailTheme();
  const width = block.props.columns === 4 ? '23%' : block.props.columns === 3 ? '31%' : '48%';
  return (
    <View style={{ marginBottom: theme.spacing.md }}>
      {block.props.title ? <Text style={{ color: theme.colors.textPrimary, fontSize: 20, fontWeight: '800', marginBottom: theme.spacing.sm }}>{block.props.title}</Text> : null}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
      {block.props.items.map((item) => <ProductCard key={item.id} item={item} width={width} />)}
    </View>
    </View>
  );
}

export function SectionHeaderBlock({ block }: BlockComponentProps<SectionHeaderProps>) {
  const theme = useRetailTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginBottom: theme.spacing.sm, marginTop: theme.spacing.sm }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.colors.textPrimary, fontSize: 21, fontWeight: '800', textAlign: block.props.alignment ?? 'left' }}>{block.props.title}</Text>
        {block.props.subtitle ? <Text style={{ color: theme.colors.textSecondary, marginTop: 3, textAlign: block.props.alignment ?? 'left' }}>{block.props.subtitle}</Text> : null}
      </View>
      {block.props.actionLabel ? <Text style={{ color: theme.colors.primary, fontWeight: '700' }}>{block.props.actionLabel}</Text> : null}
    </View>
  );
}

export function QuickActionsBlock({ block }: BlockComponentProps<QuickActionsProps>) {
  const theme = useRetailTheme();
  const router = useRouter();
  const routes: Record<string, '/(personal)' | '/(personal)/promotions' | '/(personal)/catalog' | '/(personal)/wallet' | '/(personal)/coupons' | '/(personal)/retailers' | '/(personal)/news' | '/(personal)/account'> = {
    home: '/(personal)', promotions: '/(personal)/promotions', catalog: '/(personal)/catalog', loyalty: '/(personal)/wallet', coupons: '/(personal)/coupons', stores: '/(personal)/retailers', news: '/(personal)/news', profile: '/(personal)/account',
  };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
      {block.props.items.map((item) => (
        <Pressable key={item.id} onPress={() => routes[item.id] && router.push(routes[item.id])} style={{ width: '23%', alignItems: 'center' }}>
          <View style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.button, backgroundColor: theme.colors.border }}>
            <Text style={{ color: theme.colors.primary, fontWeight: '800' }}>{(item.icon ?? item.label).slice(0, 1).toUpperCase()}</Text>
          </View>
          <Text numberOfLines={2} style={{ color: theme.colors.textPrimary, fontSize: 12, textAlign: 'center', marginTop: 6 }}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function NewsListBlock({ block }: BlockComponentProps<NewsListProps>) {
  const theme = useRetailTheme();
  return (
    <View style={{ gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
      {block.props.items.map((item) => (
        <View key={item.id} style={{ flexDirection: 'row', overflow: 'hidden', borderRadius: theme.radius.card, backgroundColor: theme.colors.surface }}>
          <View style={{ width: 96 }}><ImageOrPlaceholder imageUrl={item.imageUrl} height={96} /></View>
          <View style={{ flex: 1, padding: theme.spacing.md }}>
            <Text style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>{item.title}</Text>
            {item.summary ? <Text numberOfLines={2} style={{ color: theme.colors.textSecondary, fontSize: 12, marginTop: 4 }}>{item.summary}</Text> : null}
            {item.publishedAt ? <Text style={{ color: theme.colors.textSecondary, fontSize: 10, marginTop: 5 }}>{item.publishedAt}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function StoreListBlock({ block }: BlockComponentProps<StoreListProps>) {
  const theme = useRetailTheme();
  const [expanded, setExpanded] = useState(false);
  const anchorRef = useRef<View>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [anchor, setAnchor] = useState({ x: 16, y: insets.top, width: screenWidth - 32, height: 72 });
  const hasPersonalAccess = useAuthStore((state) => state.personalAccessToken !== null);
  const { membership, membershipsQuery } = useSelectedConsumerContext(hasPersonalAccess);
  const queryClient = useQueryClient();
  const preferredStore = useSetPreferredStore();

  function toggleStoreList() {
    const opening = !expanded;
    if (opening) anchorRef.current?.measureInWindow((x, y, width, height) => {
      // Android's measured app-window origin excludes the status bar; the translucent
      // modal covers it. Translate into the modal's full-screen coordinate system.
      if (width > 0 && height > 0) setAnchor({ x, y: y + (Platform.OS === 'android' ? insets.top : 0), width, height });
    });
    setExpanded(opening);
    if (opening && hasPersonalAccess) {
      void Promise.all([
        membershipsQuery.refetch(),
        queryClient.refetchQueries({ queryKey: ['loyalty', 'networks'], type: 'active' }),
      ]);
    }
  }

  function selectStore(storeId: string) {
    if (!membership || preferredStore.isPending) return;
    void preferredStore.mutateAsync({ tenantId: membership.tenantId, storeId })
      .then(() => setExpanded(false))
      .catch(() => undefined);
  }
  const availableBelow = screenHeight - anchor.y - anchor.height - insets.bottom - 12;
  const opensAbove = availableBelow < Math.min(160, block.props.items.length * 56 + 12);
  const dropdownMaxHeight = Math.min(280, Math.max(96,
    opensAbove ? anchor.y - insets.top - 12 : availableBelow,
  ));
  const dropdownWidth = Math.min(anchor.width, screenWidth - 24);
  return (
    <View
      ref={anchorRef}
      collapsable={false}
      style={{
        marginBottom: theme.spacing.md,
        overflow: 'visible',
        zIndex: expanded ? 100 : 1,
        elevation: expanded ? 12 : 0,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Закрити список магазинів' : 'Відкрити список магазинів'}
        accessibilityState={{ expanded }}
        onPress={toggleStoreList}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          padding: theme.spacing.md,
          borderRadius: theme.radius.card,
          backgroundColor: theme.colors.surface,
        }}
      >
        <View style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.button, backgroundColor: theme.colors.border }}>
          <Ionicons name="storefront-outline" size={21} color={theme.colors.primary} />
        </View>
        <View style={{ flex: 1, marginLeft: theme.spacing.sm }}>
          <Text style={{ color: theme.colors.textPrimary, fontSize: 17, fontWeight: '800' }}>{block.props.title || 'Магазини'}</Text>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12, marginTop: 2 }}>
            {membership?.preferredStoreName
              ?? (block.props.items.length ? `${block.props.items.length} доступних` : 'Немає доступних магазинів')}
          </Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={21} color={theme.colors.textSecondary} />
      </Pressable>
      {expanded ? (
        <Modal testID="store-list-modal" transparent visible statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={() => setExpanded(false)}>
        <View style={{ flex: 1 }}>
          <Pressable
            testID="store-list-backdrop"
            accessibilityRole="button"
            accessibilityLabel="Закрити список магазинів натисканням поза вікном"
            onPress={() => setExpanded(false)}
            style={StyleSheet.absoluteFill}
          />
        <ScrollView
          testID="store-list-dropdown"
          showsVerticalScrollIndicator
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 6, gap: 4 }}
          style={{
            position: 'absolute',
            ...(opensAbove ? { bottom: screenHeight - anchor.y + 6 } : { top: anchor.y + anchor.height + 6 }),
            left: Math.max(12, Math.min(anchor.x, screenWidth - dropdownWidth - 12)),
            width: dropdownWidth,
            maxHeight: dropdownMaxHeight,
            elevation: 14,
            borderRadius: Math.min(theme.radius.card, 16),
            backgroundColor: theme.colors.surface,
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 8 },
            shadowOpacity: 0.18,
            shadowRadius: 16,
          }}
        >
          {block.props.items.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`Обрати магазин ${item.name}`}
              accessibilityState={{ selected: membership?.preferredStoreId === item.id, disabled: !membership || preferredStore.isPending }}
              disabled={!membership || preferredStore.isPending}
              onPress={() => selectStore(item.id)}
              style={{ minHeight: 48, borderRadius: Math.min(theme.radius.button, 12), paddingHorizontal: 10, paddingVertical: 8, backgroundColor: theme.colors.background, opacity: preferredStore.isPending ? 0.6 : 1 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="location-outline" size={18} color={theme.colors.primary} />
                <Text numberOfLines={1} style={{ flex: 1, marginLeft: 8, color: theme.colors.textPrimary, fontSize: 14, fontWeight: '700' }}>{item.name}</Text>
                {membership?.preferredStoreId === item.id ? <Ionicons name="checkmark-circle" size={20} color={theme.colors.primary} /> : null}
              </View>
              {item.address ? <Text numberOfLines={1} style={{ color: theme.colors.textSecondary, fontSize: 12, marginLeft: 26, marginTop: 2 }}>{item.address}</Text> : null}
            </Pressable>
          ))}
          {!block.props.items.length ? <Text style={{ paddingVertical: theme.spacing.md, textAlign: 'center', color: theme.colors.textSecondary }}>Магазини цієї мережі поки недоступні.</Text> : null}
        </ScrollView>
        </View>
        </Modal>
      ) : null}
    </View>
  );
}
