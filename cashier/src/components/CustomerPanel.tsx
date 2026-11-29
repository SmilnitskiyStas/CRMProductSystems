import { useEffect, useRef, useState } from 'react';
import type { LoyaltyIdentifierType } from '@shared/types';

interface Props {
  online: boolean;
  busy: boolean;
  error: string | null;
  /** Manual entry by phone / card / account number (resolve-identifier). */
  identifierType: LoyaltyIdentifierType;
  onIdentifierTypeChange: (type: LoyaltyIdentifierType) => void;
  onResolveIdentifier: (type: LoyaltyIdentifierType, value: string) => void;
  onClose: () => void;
}

const LABELS: Record<LoyaltyIdentifierType, string> = {
  phone: 'Телефон', card: 'Номер картки застосунку', account: 'Номер рахунку', 'physical-card': 'Фізична картка',
};

export function CustomerPanel({ online, busy, error, identifierType, onIdentifierTypeChange, onResolveIdentifier, onClose }: Props) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = () => {
    if (busy || !online || value.trim().length < 3) return;
    onResolveIdentifier(identifierType, value);
  };

  return (
    <div className="border-b border-slate-800 bg-sky-500/10 px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold text-sky-300">Ручний пошук клієнта</span>
        <button className="btn-secondary ml-auto px-3 py-1.5 text-sm" onClick={onClose}>
          Закрити (Esc)
        </button>
      </div>

      {!online ? (
        <p className="mt-2 rounded-lg bg-amber-500/10 px-4 py-2 text-amber-300">
          Немає зв’язку — клієнта можна ідентифікувати лише онлайн. Продаж можна провести без клієнта.
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select className="field w-56 py-2 text-base" aria-label="Спосіб ідентифікації" value={identifierType}
            onChange={(e) => onIdentifierTypeChange(e.target.value as LoyaltyIdentifierType)}>
            {(Object.keys(LABELS) as LoyaltyIdentifierType[]).map((k) => (
              <option key={k} value={k}>
                {LABELS[k]}
              </option>
            ))}
          </select>
          <input
            ref={inputRef}
            className="field w-64 py-2 text-base"
            placeholder={identifierType === 'phone' ? '+380…' : 'Введіть код або номер'}
            value={value}
            inputMode={identifierType === 'physical-card' ? 'text' : 'tel'}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          <button className="btn-primary px-4 py-2 text-base" disabled={busy || value.trim().length < 3} onClick={submit}>
            {busy ? 'Пошук…' : 'Знайти'}
          </button>
        </div>
      )}
      {error && <p className="mt-2 rounded-lg bg-rose-500/10 px-4 py-2 text-rose-300">{error}</p>}
    </div>
  );
}
