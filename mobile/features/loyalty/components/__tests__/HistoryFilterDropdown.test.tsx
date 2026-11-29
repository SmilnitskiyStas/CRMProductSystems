import { useState } from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { HistoryFilterDropdown, type HistoryFilterOption } from '../HistoryFilterDropdown';

function Harness({ options }: { options: HistoryFilterOption[] }) {
  const [value, setValue] = useState<string | null>('n1');
  const [expanded, setExpanded] = useState(false);
  return <HistoryFilterDropdown label="Мережа" value={value} options={options} expanded={expanded}
    onToggle={() => setExpanded(!expanded)} onSelect={(next) => { setValue(next); setExpanded(false); }} />;
}

test('keeps options collapsed, searches by name and closes after selection', async () => {
  const screen = await render(<Harness options={[{ value: 'n1', label: 'Мережа Київ' }, { value: 'n2', label: 'Мережа Львів' }]} />);
  expect(screen.queryByRole('radio')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Мережа' }));
  await fireEvent.changeText(screen.getByLabelText('Пошук мережі'), '  ЛЬВІВ  ');
  expect(screen.queryByRole('radio', { name: 'Мережа Київ' })).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: 'Мережа Львів' }));
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.getByRole('button', { name: 'Вибрати: Мережа' }).props.accessibilityValue.text).toBe('Мережа Львів');
});

test('batches long lists, supports loading more and finds distant matches', async () => {
  const options = Array.from({ length: 1000 }, (_, index) => ({ value: `n${index}`, label: `Мережа ${index}` }));
  const screen = await render(<Harness options={options} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Вибрати: Мережа' }));
  expect(screen.getAllByRole('radio')).toHaveLength(40);
  await fireEvent.press(screen.getByRole('button', { name: 'Показати ще' }));
  expect(screen.getAllByRole('radio')).toHaveLength(80);
  await fireEvent.changeText(screen.getByLabelText('Пошук мережі'), '999');
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(screen.getByRole('radio', { name: 'Мережа 999' })).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Пошук мережі'), 'не існує');
  expect(screen.getByText('Нічого не знайдено')).toBeOnTheScreen();
});
