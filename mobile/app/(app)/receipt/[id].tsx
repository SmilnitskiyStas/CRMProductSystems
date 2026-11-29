import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { useAuthStore } from '@/features/auth/store';
import { ReceiptReceivingScreen } from '@/features/receipt/components/ReceiptReceivingScreen';

export default function ReceiptDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthStore((state) => state.user);
  if (!user?.tenantId || !id) return <Text>Відкрийте накладну в робочому обліковому записі.</Text>;
  return <ReceiptReceivingScreen key={`${user.tenantId}:${user.id}:${id}`} id={id} owner={{ tenantId: user.tenantId, userId: user.id }} />;
}
