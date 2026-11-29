import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Text, TextInput, TouchableOpacity, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { useReceipt } from '../hooks/useReceipts';
import { confirmReceipt, getReceipt, updateReceiptLine } from '../api/receiptApi';
import { readPendingReceiving, receivingMessage, type PendingReceiving, type ReceivingOwner } from '../api/receiptReceiving';
import { receiptExpiry, receiptQuantity } from '../receiptLineInput';
import { ReceiptItemRow } from './ReceiptItemRow';
import { receiptNumber, type Receipt, type ReceiptItem } from '../types';
import { useAuthStore } from '@/features/auth/store';
import { getSessionEpoch } from '@/features/auth/session';
import { listOperationalMutations, reconcileReceiptOperations } from '@/features/offline-mutations/operationalQueue';
import { queryClient } from '@/lib/query-client';

export function ReceiptReceivingScreen({ id, owner }: { id: string; owner: ReceivingOwner }) {
  const router = useRouter();
  const { data: receipt, isLoading } = useReceipt(id);
  const [pending, setPending] = useState<PendingReceiving | null>(null);
  const [ready, setReady] = useState(false);
  const [oldQueue, setOldQueue] = useState(false);
  const [oldOperationIds, setOldOperationIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [reviewRequired, setReviewRequired] = useState(false);
  const [posted, setPosted] = useState<Receipt | null>(null);
  const [editing, setEditing] = useState<ReceiptItem | null>(null);
  const [quantity, setQuantity] = useState('');
  const [expiry, setExpiry] = useState('');
  const [batch, setBatch] = useState('');
  const [notes, setNotes] = useState('');
  const lock = useRef(false);
  const active = useRef(true);
  const epoch = useRef(getSessionEpoch());
  const current = () => {
    const state = useAuthStore.getState();
    return active.current && epoch.current === getSessionEpoch() && Boolean(state.workspaceAccessToken)
      && state.user?.id === owner.userId && state.user.tenantId === owner.tenantId;
  };
  const loadLocal = async () => {
    const saved = await readPendingReceiving(id, owner);
    const queue = await listOperationalMutations(owner);
    const old = queue.filter((entry) => entry.status !== 'reconciled' && (entry.mutation.kind === 'receipt.item' || entry.mutation.kind === 'receipt.confirm')
      && entry.mutation.payload.receiptId === id);
    return { saved, ids: old.map((entry) => entry.operationId) };
  };
  const applyLocal = ({ saved, ids }: Awaited<ReturnType<typeof loadLocal>>) => {
    if (!current()) return;
    setPending(saved); setOldQueue(ids.length > 0); setOldOperationIds(ids);
    setReady(true);
  };
  const checkLocal = async () => { applyLocal(await loadLocal()); };
  useEffect(() => {
    active.current = true;
    void loadLocal().then(applyLocal).catch((error) => { if (current()) setMessage(receivingMessage(error)); });
    return () => { active.current = false; };
    // Component is keyed by receipt + owner; recover before any mutation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(action: () => Promise<void>) {
    if (lock.current || !current()) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const network = await NetInfo.fetch();
      if (!current()) return;
      if (!network.isConnected || network.isInternetReachable === false) {
        setMessage('Для збереження та підтвердження потрібне з’єднання. Приймання не надсилається автоматично.'); return;
      }
      await action();
    } catch (error) {
      if (current()) {
        setMessage(receivingMessage(error)); setReviewRequired(true);
        try { await checkLocal(); } catch (storageError) { setReady(false); setMessage(receivingMessage(storageError)); }
      }
    } finally { lock.current = false; if (current()) setBusy(false); }
  }
  function review() {
    void run(async () => {
      await checkLocal();
      const fresh = await getReceipt(id);
      if (!current()) return;
      queryClient.setQueryData(['receipts', id], fresh); setEditing(null); setReviewRequired(false);
    });
  }
  function edit(item: ReceiptItem) {
    if (blocked || !canEdit) return;
    setEditing(item); setQuantity(String(item.quantityReceived ?? item.quantityOrdered));
    setExpiry(item.expiryDate ?? ''); setBatch(item.batchNumber ?? ''); setNotes(item.discrepancyNotes ?? '');
  }
  function save() {
    if (!editing || !receipt || blocked || !canEdit) return;
    const parsedQuantity = receiptQuantity(quantity), parsedExpiry = receiptExpiry(expiry);
    if (parsedQuantity === null || !parsedExpiry) { setMessage('Вкажіть кількість із максимум двома десятковими знаками та чинну дату РРРР-ММ-ДД.'); return; }
    void run(async () => {
      if (await readPendingReceiving(id, owner)) throw new Error('Receiving confirmation already exists');
      if (!current()) return;
      const fresh = await updateReceiptLine(id, { itemId: editing.id, quantityReceived: parsedQuantity,
        expiryDate: parsedExpiry, batchNumber: batch, discrepancyNotes: notes }, owner);
      if (!current()) return;
      queryClient.setQueryData(['receipts', id], fresh); setEditing(null);
    });
  }
  function confirm() {
    if (!receipt || !ready || oldQueue || busy || !allowed || (!pending && (reviewRequired || editing || !allProcessed || !canEdit))) return;
    void run(async () => {
      const result = await confirmReceipt(id, undefined, { ...owner, locationId: receipt.destinationStoreId, expectedFingerprint: receipt.receivingFingerprint });
      if (!current()) return;
      queryClient.setQueryData(['receipts', id], result); setPosted(result); setEditing(null);
      await checkLocal();
      await Promise.all(['receipts', 'stock', 'dashboard', 'stock-history'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    });
  }

  function reconcileOld() {
    if (!receipt?.receivingFingerprint || !allowed || busy || pending || !oldQueue) return;
    const fingerprint = receipt.receivingFingerprint;
    Alert.alert('Звірка попередніх операцій', 'Підтверджую, що перевірив показані кількості, партії та строки на сервері. Старі запити залишаться в локальній історії без повторного надсилання.', [
      { text: 'Скасувати', style: 'cancel' },
      { text: 'Підтверджую звірку', onPress: () => { void run(async () => {
        const fresh = await getReceipt(id);
        if (!current()) return;
        if (fresh.receivingFingerprint !== fingerprint) throw new Error('Receipt changed during review');
        await reconcileReceiptOperations(owner, id, oldOperationIds, fingerprint, current);
        await checkLocal(); setReviewRequired(true);
      }); } },
    ]);
  }

  if (isLoading) return <SafeAreaView className="flex-1 items-center justify-center"><ActivityIndicator /></SafeAreaView>;
  if (!receipt) return <SafeAreaView className="flex-1 items-center justify-center"><Text>Приймання не знайдено</Text><TouchableOpacity onPress={() => router.back()}><Text>Назад</Text></TouchableOpacity></SafeAreaView>;
  const user = useAuthStore.getState().user;
  const allowed = Boolean(user && ['storekeeper', 'store_manager', 'network_manager', 'enterprise_admin'].includes(user.role) && user.permissions?.receipts !== false);
  const canEdit = allowed && ['draft', 'ordered', 'in_transit'].includes(receipt.status)
    && !(receipt.status === 'draft' && receipt.source === 'auto_replenishment' && receipt.takenByUserId && receipt.takenByUserId !== owner.userId);
  const blocked = !ready || busy || Boolean(pending) || oldQueue || reviewRequired;
  const allProcessed = receipt.items.length > 0 && receipt.items.every((item) => item.isProcessed)
    && receipt.items.some((item) => (item.quantityReceived ?? 0) > 0);
  const processedCount = receipt.items.filter((item) => item.isProcessed).length;

  return <SafeAreaView className="flex-1 bg-gray-50">
    <Stack.Screen options={{ headerShown: true, title: `Приймання №${receiptNumber(receipt)}`, headerBackTitle: '' }} />
    <View className="px-4 py-3 bg-white">
      <Text>{receipt.supplierName ?? 'Без постачальника'} → {receipt.destinationStoreName}</Text>
      <Text>Оброблено: {processedCount} / {receipt.items.length}</Text>
      {pending && <Text accessibilityRole="alert">Є збережений запит із непідтвердженим результатом. Редагування заблоковане. Повторіть цей запит, щоб отримати результат.</Text>}
      {oldQueue && <Text accessibilityRole="alert">Є раніше збережені операції цієї накладної. Перевірте їхню синхронізацію та стан накладної перед новим підтвердженням.</Text>}
      {oldQueue && receipt.receivingFingerprint && !pending && <TouchableOpacity disabled={busy || !allowed} onPress={reconcileOld}><Text>Звірити попередні операції</Text></TouchableOpacity>}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      <TouchableOpacity disabled={busy} onPress={review}><Text>Оновити й переглянути</Text></TouchableOpacity>
      {posted && <View accessibilityRole="alert"><Text>{posted.erpReplayed ? 'Отримано результат попереднього приймання' : 'Накладну прийнято'}</Text>
        {posted.erpPostingId && <Text>Проведення: {posted.erpPostingId}</Text>}
        {posted.erpDocumentId && <Text>Документ: {posted.erpDocumentId}</Text>}
      </View>}
    </View>
    <FlatList data={receipt.items} keyExtractor={(item) => item.id} renderItem={({ item }) =>
      <ReceiptItemRow item={item} onPress={canEdit && !blocked ? () => edit(item) : undefined} />} />
    {editing && <View className="px-4 py-2 bg-white">
      <Text>{editing.productName} ({editing.unit ?? 'од.'})</Text>
      <TextInput accessibilityLabel="Отримана кількість" keyboardType="decimal-pad" value={quantity} onChangeText={setQuantity} editable={!blocked} />
      <TextInput accessibilityLabel="Строк придатності РРРР-ММ-ДД" placeholder="РРРР-ММ-ДД" value={expiry} onChangeText={setExpiry} editable={!blocked} />
      <TextInput accessibilityLabel="Номер партії" value={batch} onChangeText={setBatch} editable={!blocked} />
      <TextInput accessibilityLabel="Примітка розбіжності" value={notes} onChangeText={setNotes} editable={!blocked} />
      <TouchableOpacity disabled={blocked} onPress={save}><Text>Зберегти позицію</Text></TouchableOpacity>
      <TouchableOpacity disabled={busy} onPress={() => setEditing(null)}><Text>Закрити редагування</Text></TouchableOpacity>
    </View>}
    {(canEdit || pending) && <TouchableOpacity accessibilityRole="button" disabled={!allowed || !ready || busy || oldQueue || (!pending && (reviewRequired || !allProcessed || Boolean(editing)))} onPress={confirm} className="p-4 bg-white">
      {busy ? <ActivityIndicator /> : <Text>{pending ? 'Повторити збережений запит' : 'Підтвердити приймання'}</Text>}
    </TouchableOpacity>}
  </SafeAreaView>;
}
