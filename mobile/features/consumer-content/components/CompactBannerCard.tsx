import { useState } from 'react';
import { Image, Pressable, Text, View, type ViewStyle } from 'react-native';
import { useRetailTheme } from '@/features/theme/RetailThemeProvider';

export const COMPACT_BANNER_IMAGE_HEIGHT = 112;

export function CompactBannerCard({ title, imageUrl, onPress, style, testID }: {
  title: string;
  imageUrl?: string | null;
  onPress: () => void;
  style?: ViewStyle;
  testID?: string;
}) {
  const theme = useRetailTheme();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  return <Pressable
    testID={testID}
    accessibilityRole="button"
    accessibilityLabel={`Відкрити банер: ${title}`}
    accessibilityHint="Переглянути докладну інформацію"
    onPress={onPress}
    style={{ overflow: 'hidden', borderRadius: theme.radius.card, backgroundColor: theme.colors.surface, ...style }}
  >
    {imageUrl && failedImageUrl !== imageUrl ? <Image
      testID="remote-image"
      source={{ uri: imageUrl }}
      resizeMode="cover"
      style={{ width: '100%', height: COMPACT_BANNER_IMAGE_HEIGHT }}
      onError={() => setFailedImageUrl(imageUrl)}
    /> : <View testID="image-placeholder" style={{ width: '100%', height: COMPACT_BANNER_IMAGE_HEIGHT, backgroundColor: theme.colors.border }} />}
    <View style={{ paddingHorizontal: 12, paddingVertical: 10 }}>
      <Text numberOfLines={2} ellipsizeMode="tail" style={{ color: theme.colors.textPrimary, fontSize: 16, lineHeight: 22, fontWeight: '700' }}>{title}</Text>
    </View>
  </Pressable>;
}
