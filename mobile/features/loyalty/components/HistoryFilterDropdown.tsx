import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

export interface HistoryFilterOption { value: string | null; label: string }

export function HistoryFilterDropdown({ label, value, options, expanded, onToggle, onSelect }: {
  label: 'Мережа' | 'Магазин'; value: string | null; options: HistoryFilterOption[];
  expanded: boolean; onToggle: () => void; onSelect: (value: string | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(40);
  const selected = options.find((option) => option.value === value)?.label ?? 'Оберіть зі списку';
  const query = search.trim().toLocaleLowerCase('uk-UA');
  const filtered = options.filter((option) => option.label.toLocaleLowerCase('uk-UA').includes(query));

  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={`Вибрати: ${label}`}
      accessibilityValue={{ text: selected }} accessibilityState={{ expanded }}
      onPress={() => { Keyboard.dismiss(); setSearch(''); setVisibleCount(40); onToggle(); }}
      className="min-h-12 flex-row items-center rounded-xl border border-gray-200 bg-gray-50 px-3 py-3">
      <Text numberOfLines={1} className="flex-1 font-semibold text-gray-800">{selected}</Text>
      <Text className="ml-3 text-lg text-gray-500">{expanded ? '▴' : '▾'}</Text>
    </Pressable>
    {expanded ? <View className="mt-2 rounded-xl border border-gray-200 bg-white p-2">
      <TextInput accessibilityLabel={label === 'Мережа' ? 'Пошук мережі' : 'Пошук магазину'}
        placeholder={label === 'Мережа' ? 'Пошук мережі' : 'Пошук магазину'} value={search}
        onChangeText={(text) => { setSearch(text); setVisibleCount(40); }} autoCorrect={false}
        className="mb-2 min-h-11 rounded-lg bg-gray-100 px-3 py-2 text-gray-900" />
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 240 }}>
        {filtered.slice(0, visibleCount).map((option) => <Pressable key={option.value ?? 'all'}
          accessibilityRole="radio" accessibilityLabel={option.label} accessibilityState={{ checked: option.value === value }}
          onPress={() => { Keyboard.dismiss(); onSelect(option.value); }}
          className={`min-h-11 flex-row items-center rounded-lg px-3 py-2 ${option.value === value ? 'bg-green-50' : ''}`}>
          <Text className={`flex-1 ${option.value === value ? 'font-semibold text-green-800' : 'text-gray-700'}`}>{option.label}</Text>
          {option.value === value ? <Text className="ml-2 text-green-700">✓</Text> : null}
        </Pressable>)}
        {filtered.length === 0 ? <Text className="p-3 text-gray-500">Нічого не знайдено</Text> : null}
        {filtered.length > visibleCount ? <Pressable accessibilityRole="button"
          onPress={() => setVisibleCount((count) => count + 40)} className="min-h-11 items-center justify-center p-3">
          <Text className="font-semibold text-green-700">Показати ще</Text>
        </Pressable> : null}
      </ScrollView>
    </View> : null}
  </View>;
}
