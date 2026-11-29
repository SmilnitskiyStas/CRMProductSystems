import { loyaltyContext } from '@shared/loyaltyContext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BenefitGrant, CatalogItem, CatalogStatus, LoyaltyIdentifierType, LoyaltyMember, PaymentType, Result, ShiftInfo } from '@shared/types';
import { isBareBenefitCode, isExplicitBenefitCode, routeScan } from '@shared/scanRouting';
import { playTone } from '../lib/beep';
import { CustomerPanel } from '../components/CustomerPanel';
import {
  addItem,
  priceCart,
  isWholeUnit,
  removeLine,
  setQuantity,
  type CartLine,
} from '@shared/cart';
import { formatMoney } from '@shared/money';
import type { PromotionRule } from '@shared/promotions/engine';
import { SaleSubmitter, type SubmissionState } from '@shared/saleSubmission';
import { CASHIER_ACTIVITY_EVENT } from '../hooks/useIdleLogout';
import { PaymentDialog } from '../components/PaymentDialog';
import { ReceiptDialog } from '../components/ReceiptDialog';
import { CameraPanel, type ScanOutcome } from '../components/CameraPanel';
import { useScanner } from '../hooks/useScanner';

interface Props {
  shift: ShiftInfo;
  online: boolean;
  onOpenShiftScreen: () => void;
  onOpenQueue: () => void;
  onOpenPrint: () => void;
  onLogout: () => void;
}

const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;

export function CheckoutScreen({ shift, online, onOpenShiftScreen, onOpenQueue, onOpenPrint, onLogout }: Props) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [catalog, setCatalog] = useState<CatalogStatus | null>(null);
  const [payment, setPayment] = useState<PaymentType | null>(null);
  const [paymentQuote, setPaymentQuote] = useState<{ id: string; total: number; benefitDiscountAmount?: number | null } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  // Loyalty member attached to THIS cart (detached on sale completion, cart clear, logout/unmount)
  const [member, setMember] = useState<LoyaltyMember | null>(null);
  const [benefitGrant, setBenefitGrant] = useState<BenefitGrant | null>(null);
  const [customerMode, setCustomerMode] = useState(false);
  const [identifierType, setIdentifierType] = useState<LoyaltyIdentifierType>('phone');
  const [customerBusy, setCustomerBusy] = useState(false);
  const [customerError, setCustomerError] = useState<string | null>(null);
  const scansInFlight = useRef(0);
  const customerCodesInFlight = useRef(new Set<string>());
  const benefitCodesInFlight = useRef(new Set<string>());
  const benefitScanOrder = useRef(0);
  const lastBenefitChange = useRef(0);
  const customerAttempt = useRef(0);
  const resolvingCustomer = useRef(false);
  const startingPayment = useRef(false);
  const [submission, setSubmission] = useState<SubmissionState>({ status: 'idle' });
  const searchRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();

  const submitter = useMemo(
    () => new SaleSubmitter((req) => window.cashier.submitSale(req), () => crypto.randomUUID(), setSubmission),
    [],
  );

  // Published promotion rules (synced + cached in main, so they also apply offline). The cart is priced
  // through the same engine the server uses; the server stays authoritative at sale time.
  const [promoRules, setPromoRules] = useState<PromotionRule[]>([]);
  const [storeTimeZone, setStoreTimeZone] = useState<string | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const apply = (p: { rules: PromotionRule[]; storeTimeZone: string | null }) => {
      setPromoRules(p.rules);
      setStoreTimeZone(p.storeTimeZone ?? null);
    };
    void window.cashier.getPromotions().then(apply);
    const off = window.cashier.onPromotionsChange(apply);
    const t = setInterval(() => setTick(Date.now()), 30_000); // time-window rules flip on the minute
    return () => {
      off();
      clearInterval(t);
    };
  }, []);
  const benefitExpiresAt = benefitGrant ? Date.parse(benefitGrant.expiresAt) : null;
  const benefitIsActive = benefitExpiresAt !== null && benefitExpiresAt > tick;
  useEffect(() => {
    if (benefitExpiresAt === null || !Number.isFinite(benefitExpiresAt)) return;
    const timeout = setTimeout(() => setTick(Date.now()), Math.max(0, benefitExpiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [benefitExpiresAt]);
  const priced = useMemo(
    () =>
      priceCart(cart, promoRules, {
        storeId: shift.storeId,
        at: tick,
        storeTimeZone,
        membership: loyaltyContext(member),
      }, benefitIsActive ? benefitGrant?.benefit : null),
    [cart, promoRules, shift.storeId, tick, member, storeTimeZone, benefitGrant, benefitIsActive],
  );
  const total = priced.total;
  const intentRef = useRef({ cart, member, benefitGrant }); intentRef.current = { cart, member, benefitGrant };
  const dialogOpen = quoting || payment !== null || submission.status === 'completed' || confirmClear;

  const flash = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  // Catalog status
  useEffect(() => {
    void window.cashier.catalogStatus().then(setCatalog);
    return window.cashier.onCatalogChange(setCatalog);
  }, []);

  // A changed cart means a different sale: it must not reuse the previous ClientTransactionId.
  const changeCart = useCallback(
    (fn: (c: CartLine[]) => CartLine[]) => {
      submitter.reset();
      setCart(fn);
    },
    [submitter],
  );

  const addScanned = useCallback(
    async (item: CatalogItem, barcode: string): Promise<boolean> => {
      if (item.price == null) {
        flash(`«${item.name}»: ціну не задано, продаж неможливий.`, 'error');
        return false;
      }
      changeCart((c) => addItem(c, item, barcode));
      setSelected(item.id);
      return true;
    },
    [changeCart, flash],
  );

  const lookupProduct = useCallback(
    async (code: string): Promise<ScanOutcome | null> => {
      let item = await window.cashier.lookupBarcode(code);
      if (!item && code.length === 12) item = await window.cashier.lookupBarcode('0' + code); // UPC-A stored as EAN-13
      if (!item) return null;
      const added = await addScanned(item, code);
      return added ? { kind: 'added', name: item.name } : { kind: 'noprice', name: item.name };
    },
    [addScanned],
  );

  const unknownScan = useCallback((): ScanOutcome => {
    flash(online ? 'Код не знайдено серед товарів, карток лояльності та чинних пільг.' :
      'Код не знайдено в локальному каталозі. Для перевірки картки або пільги потрібен зв’язок.', 'error');
    return { kind: 'notfound' };
  }, [flash, online]);

  const resolveMember = useCallback(
    async (lookup: () => Promise<Result<LoyaltyMember>>,
      source: 'manual' | 'mobile' | 'physical'): Promise<ScanOutcome> => {
      const attempt = ++customerAttempt.current;
      resolvingCustomer.current = true;
      setCustomerBusy(true);
      window.dispatchEvent(new Event(CASHIER_ACTIVITY_EVENT)); // customer scans count as activity (idle logout)
      try {
        const r = await lookup();
        if (attempt !== customerAttempt.current) return { kind: 'ignored' };
        if (r.ok) {
          setMember(r.data);
          setCustomerMode(false);
          setCustomerError(null);
          flash(`Клієнт: ${r.data.customerName ?? 'учасник програми лояльності'}`);
          return { kind: 'customer', name: r.data.customerName ?? '' };
        }
        if (source === 'physical' && (r.error.status === 404 || r.error.status === 403)) return unknownScan();
        if (source === 'manual') setCustomerError(r.error.message);
        else flash(r.error.message, 'error');
        return { kind: 'customer_error' };
      } catch {
        if (attempt !== customerAttempt.current) return { kind: 'ignored' };
        const message = 'Не вдалося ідентифікувати клієнта. Спробуйте ще раз.';
        if (source === 'manual') setCustomerError(message);
        else flash(message, 'error');
        return { kind: 'customer_error' };
      } finally {
        if (attempt === customerAttempt.current) {
          resolvingCustomer.current = false;
          setCustomerBusy(false);
        }
      }
    },
    [flash, unknownScan],
  );

  const resolveBenefit = useCallback(async (code: string): Promise<ScanOutcome | null> => {
    if (!online) return null;
    if (benefitCodesInFlight.current.has(code)) return { kind: 'ignored' };
    benefitCodesInFlight.current.add(code);
    const order = ++benefitScanOrder.current;
    try {
      const result = await window.cashier.resolveBenefitCode(code);
      if (!result.ok) {
        flash(result.error.status === 426 ? result.error.message : 'Не вдалося перевірити пільговий код. Спробуйте ще раз.', 'error');
        return { kind: 'benefit_error' };
      }
      if (!result.data) return null;
      if (order < lastBenefitChange.current) return { kind: 'ignored' };
      lastBenefitChange.current = order;
      submitter.reset();
      setTick(Date.now());
      setBenefitGrant(result.data);
      flash(`Пільговий код зафіксовано: ${result.data.benefit.name}`);
      return { kind: 'benefit' };
    } finally {
      benefitCodesInFlight.current.delete(code);
    }
  }, [flash, online, submitter]);

  const removeBenefit = useCallback(() => {
    lastBenefitChange.current = ++benefitScanOrder.current;
    submitter.reset();
    setBenefitGrant(null);
  }, [submitter]);

  const onScan = useCallback(
    async (code: string): Promise<ScanOutcome> => {
      const value = code.trim();
      if (!value || startingPayment.current) return { kind: 'ignored' };
      const resolveScannedCustomer = async (customerCode: string, source: 'physical' | 'mobile'): Promise<ScanOutcome> => {
        if (customerCodesInFlight.current.has(customerCode)) return { kind: 'ignored' };
        customerCodesInFlight.current.add(customerCode);
        try {
          return await resolveMember(() => source === 'physical'
            ? window.cashier.resolveLoyaltyIdentifier('physical-card', customerCode)
            : window.cashier.resolveLoyaltyCode(customerCode), source);
        } finally {
          customerCodesInFlight.current.delete(customerCode);
        }
      };
      scansInFlight.current++;
      try {
        return await routeScan(value, {
          product: lookupProduct,
          benefit: resolveBenefit,
          mobile: (c) => {
            if (online) return resolveScannedCustomer(c, 'mobile');
            flash('Для ідентифікації клієнта потрібен зв’язок.', 'error');
            return Promise.resolve({ kind: 'customer_error' });
          },
          physical: (c) => online
            ? resolveScannedCustomer(c, 'physical')
            : Promise.resolve(unknownScan()),
          unknown: unknownScan,
        });
      } catch {
        flash('Не вдалося обробити сканування. Спробуйте ще раз.', 'error');
        return { kind: 'notfound' };
      } finally {
        scansInFlight.current--;
      }
    },
    [flash, lookupProduct, online, resolveBenefit, resolveMember, unknownScan],
  );

  useScanner(!dialogOpen, (code) => void onScan(code).then((outcome) => {
    if (outcome.kind === 'customer' || outcome.kind === 'benefit') playTone('ok');
    else if (outcome.kind === 'customer_error' || outcome.kind === 'benefit_error') playTone('error');
  }));

  // Webcam scanner (panel visibility and last camera are remembered in config)
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraDevice, setCameraDevice] = useState<string | null>(null);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  useEffect(() => {
    void window.cashier.getCameraPrefs().then((p) => {
      setCameraOn(p.enabled);
      setCameraDevice(p.deviceId);
      setPrefsLoaded(true);
    });
  }, []);
  const saveCamera = useCallback((enabled: boolean, deviceId: string | null) => {
    void window.cashier.saveCameraPrefs({ enabled, deviceId });
  }, []);
  const toggleCamera = useCallback(() => {
    setCameraOn((on) => {
      saveCamera(!on, cameraDevice);
      return !on;
    });
  }, [saveCamera, cameraDevice]);
  const onCameraCode = useCallback(
    async (code: string): Promise<ScanOutcome> => {
      window.dispatchEvent(new Event(CASHIER_ACTIVITY_EVENT)); // a camera scan counts as activity
      const out = await onScan(code);
      if (out.kind === 'added') flash(`Додано: ${out.name}`);
      return out;
    },
    [onScan, flash],
  );

  // Manual search (debounced)
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => void window.cashier.searchCatalog(q).then(setResults), 120);
    return () => clearTimeout(t);
  }, [query]);

  const pickResult = async (item: CatalogItem) => {
    await addScanned(item, item.barcodes[0] ?? '');
    setQuery('');
    setResults([]);
  };

  const onSearchEnter = async () => {
    const q = query.trim();
    if (!q) return;
    if (isExplicitBenefitCode(q) || isBareBenefitCode(q)) {
      const outcome = await onScan(q);
      if (outcome.kind === 'notfound' || outcome.kind === 'benefit_error' || outcome.kind === 'customer_error') {
        return;
      }
      setQuery('');
      setResults([]);
      return;
    }
    const exact = await window.cashier.lookupBarcode(q);
    const item = exact ?? results[0];
    if (!item) return flash('Нічого не знайдено.', 'error');
    await addScanned(item, exact ? q : (item.barcodes[0] ?? ''));
    setQuery('');
    setResults([]);
  };

  const openPayment = useCallback(
    async (type: PaymentType) => {
      if (scansInFlight.current || resolvingCustomer.current)
        return flash('Зачекайте, поки каса обробить сканування.');
      if (cart.length === 0) return flash('Кошик порожній.', 'error');
      if (startingPayment.current) return;
      startingPayment.current = true;
      setQuoting(true); const intent = intentRef.current;
      try {
        const quote = await window.cashier.quoteSale({ shiftId: shift.shiftId,
          items: cart.map(l => ({ barcode: l.barcode, quantity: l.quantity })),
          paymentType: 'Card', paymentAmount: 0, loyaltyMember: member, benefitGrant });
        if (intent.cart !== intentRef.current.cart || intent.member !== intentRef.current.member
          || intent.benefitGrant !== intentRef.current.benefitGrant)
          return flash('Кошик змінився. Повторіть підтвердження ціни.', 'error');
        if (!quote.ok) return flash(quote.message, 'error');
        if (!quote.quoteId) return flash('Не отримано підтвердження ціни.', 'error');
        setPaymentQuote({ id: quote.quoteId, total: quote.sale.subtotal, benefitDiscountAmount: quote.sale.benefitDiscountAmount });
        setCart(rows => rows.map(l => { const priced = quote.sale.items.find(i => i.barcode === l.barcode);
          return priced?.regularUnitPrice !== undefined ? { ...l, price: priced.regularUnitPrice } : l; }));
        setPayment(type);
      } catch { flash('Не вдалося підтвердити ціну. Повторіть перегляд кошика.', 'error'); }
      finally {
        startingPayment.current = false;
        setQuoting(false);
      }
    },
    [cart, member, benefitGrant, shift.shiftId, flash],
  );

  const openClear = useCallback(() => {
    if (scansInFlight.current || resolvingCustomer.current)
      return flash('Зачекайте, поки каса обробить сканування.');
    if (cart.length || member || benefitGrant) setConfirmClear(true);
  }, [cart.length, member, benefitGrant, flash]);

  const closePayment = () => {
    if (submission.status !== 'pending') {
      // keep the id only while retrying an uncertain result; leaving the dialog starts fresh
      if (submission.status !== 'completed') submitter.reset();
      setPayment(null);
      setPaymentQuote(null);
    }
  };

  const confirmPayment = (type: PaymentType, paymentAmount: number) => {
    if (!paymentQuote) return;
    void submitter.submit({
      quoteId: paymentQuote.id,
      expectedTotal: paymentQuote.total,
      shiftId: shift.shiftId,
      items: cart.map((l) => ({ barcode: l.barcode, quantity: l.quantity })),
      paymentType: type,
      paymentAmount,
      loyaltyMember: member,
      benefitGrant,
    });
  };

  const finishSale = useCallback(() => {
    setCart([]);
    setSelected(null);
    setPayment(null);
    setPaymentQuote(null);
    setMember(null); // the member belongs to the finished sale
    removeBenefit();
    searchRef.current?.focus();
  }, [removeBenefit]);

  // Hotkeys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen) return;
      const inText = isTextTarget(e.target);
      switch (e.key) {
        case 'F2':
          e.preventDefault();
          searchRef.current?.focus();
          searchRef.current?.select();
          return;
        case 'F3':
          e.preventDefault();
          return toggleCamera();
        case 'F4':
          e.preventDefault();
          setCustomerError(null);
          return setCustomerMode((on) => !on);
        case 'F5':
          e.preventDefault();
          return openPayment('Cash');
        case 'F6':
          e.preventDefault();
          return openPayment('Card');
        case 'F8':
          e.preventDefault();
          return openClear();
        case 'F9':
          e.preventDefault();
          return onOpenShiftScreen();
        case 'F10':
          e.preventDefault();
          return onOpenQueue();
        case 'F12':
          e.preventDefault();
          return onLogout();
      }
      if (inText) return;
      const idx = cart.findIndex((l) => l.itemId === selected);
      if (e.key === 'ArrowDown' && cart.length) setSelected(cart[Math.min(idx + 1, cart.length - 1)].itemId);
      else if (e.key === 'ArrowUp' && cart.length) setSelected(cart[Math.max(idx - 1, 0)].itemId);
      else if (selected && (e.key === '+' || e.key === '=')) {
        const l = cart[idx];
        if (l) changeCart((c) => setQuantity(c, l.itemId, l.quantity + 1));
      } else if (selected && e.key === '-') {
        const l = cart[idx];
        if (l) changeCart((c) => setQuantity(c, l.itemId, l.quantity - 1));
      } else if (selected && e.key === 'Delete') changeCart((c) => removeLine(c, selected));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogOpen, cart, selected, openPayment, openClear, onOpenShiftScreen, onOpenQueue, onLogout, changeCart, toggleCamera]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* header */}
      <header className="flex items-center gap-3 border-b border-slate-800 px-5 py-3">
        <div className="relative flex-1">
          <input
            ref={searchRef}
            className="field"
            aria-label="Пошук товару або введення пільгового коду"
            placeholder="Назва, штрихкод або пільговий код (F2)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void onSearchEnter()}
            autoFocus
          />
          {results.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-96 overflow-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
              {results.map((r) => (
                <button
                  key={r.id}
                  onClick={() => void pickResult(r)}
                  className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-slate-800"
                >
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 font-semibold text-brand-400">
                    {r.price != null ? formatMoney(r.price) : 'без ціни'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="btn-secondary px-4 py-2 text-base" onClick={() => void window.cashier.syncCatalog()}>
          {catalog?.syncing ? 'Синхронізація…' : `Каталог: ${catalog?.count ?? 0}`}
        </button>
        <button
          className={`px-4 py-2 text-base ${cameraOn ? 'btn-primary' : 'btn-secondary'}`}
          onClick={toggleCamera}
          title="Сканувати штрихкод веб-камерою"
        >
          Камера (F3)
        </button>
        <button
          className={`px-4 py-2 text-base ${member || customerMode ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => {
            setCustomerError(null);
            setCustomerMode((on) => !on);
          }}
          title="Знайти клієнта вручну"
        >
          Клієнт (F4)
        </button>
        <button className="btn-secondary px-4 py-2 text-base" onClick={onOpenQueue}>
          Черга (F10)
        </button>
        <button className="btn-secondary px-4 py-2 text-base" onClick={onOpenPrint} title="Налаштування">
          Друк
        </button>
        <button className="btn-secondary px-4 py-2 text-base" onClick={onOpenShiftScreen}>
          Зміна (F9)
        </button>
        <button className="btn-secondary px-4 py-2 text-base" onClick={onLogout}>
          Вийти (F12)
        </button>
      </header>

      {catalog?.error && (
        <p className="bg-amber-500/10 px-5 py-2 text-sm text-amber-300">
          Каталог не оновлено: {catalog.error}. Використовується локальна копія ({catalog.count} товарів).
        </p>
      )}
      {!online && (
        <p className="bg-amber-500/10 px-5 py-2 text-sm text-amber-300">
          Офлайн-режим: продажі зберігаються в локальній черзі й відправляться автоматично, коли зв’язок відновиться. Ціни - з локального каталогу.
        </p>
      )}
      {customerBusy && !customerMode && (
        <p role="status" className="bg-sky-500/10 px-5 py-2 text-sm text-sky-300">Перевіряємо картку лояльності…</p>
      )}

      {customerMode && (
        <CustomerPanel
          online={online}
          busy={customerBusy}
          error={customerError}
          identifierType={identifierType}
          onIdentifierTypeChange={setIdentifierType}
          onResolveIdentifier={(type, value) => void resolveMember(
            () => window.cashier.resolveLoyaltyIdentifier(type, value), 'manual',
          ).then((outcome) => {
            if (outcome.kind === 'customer') playTone('ok');
            else if (outcome.kind === 'customer_error') playTone('error');
          })}
          onClose={() => setCustomerMode(false)}
        />
      )}

      {/* body */}
      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          {member && (
            <div className="flex items-center gap-3 border-b border-slate-800 bg-sky-500/10 px-5 py-2">
              <span className="font-semibold text-sky-200">{member.customerName ?? 'Клієнт'}</span>
              {member.maskedPhone && <span className="text-slate-400">{member.maskedPhone}</span>}
              {member.membershipId ? (
                <span className="text-slate-300">Бонуси: {formatMoney(member.balance).replace(' ₴', '')}</span>
              ) : <span className="text-slate-300">Фізична картка</span>}
              {member.tierName && (
                <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-sm font-semibold text-sky-300">
                  {member.tierName}
                  {member.tierDiscountPercent ? ` −${member.tierDiscountPercent}%` : ''}
                </span>
              )}
              <button
                className="ml-auto rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800"
                title="Відв’язати клієнта"
                onClick={() => setMember(null)}
              >
                ✕
              </button>
            </div>
          )}
          {benefitGrant && (
            <div className="flex items-center gap-3 border-b border-slate-800 bg-emerald-500/10 px-5 py-2">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-3">
                  <span className="font-semibold text-emerald-200">Пільговий код: {benefitGrant.benefit.name}</span>
                  <span className="text-slate-300">{benefitGrant.benefit.code}</span>
                  {benefitIsActive && (benefitGrant.benefit.discountPercent ?? 0) > 0 && (
                    <span className="text-emerald-200">−{benefitGrant.benefit.discountPercent}%</span>
                  )}
                </div>
                {benefitIsActive && (benefitGrant.benefit.allowBonusRedemption === false || benefitGrant.benefit.allowBonusAccrual === false) && (
                  <div className="flex flex-wrap gap-x-3 text-sm text-slate-300">
                    {benefitGrant.benefit.allowBonusRedemption === false && <span>Списання бонусів недоступне</span>}
                    {benefitGrant.benefit.allowBonusAccrual === false && <span>Бонуси не нараховуються</span>}
                  </div>
                )}
                {!benefitIsActive && (
                  <p role="status" className="text-sm text-amber-300">Термін дії минув. Відскануйте код ще раз або приберіть його.</p>
                )}
              </div>
              <button type="button" className="btn-secondary ml-auto shrink-0" onClick={removeBenefit}>
                Прибрати пільгу
              </button>
            </div>
          )}
          <div className="grid grid-cols-[1fr_9rem_8rem_8rem_3rem] gap-3 border-b border-slate-800 px-5 py-2 text-sm text-slate-500">
            <span>Товар</span>
            <span className="text-center">Кількість</span>
            <span className="text-right">Ціна</span>
            <span className="text-right">Сума</span>
            <span />
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {cart.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xl text-slate-600">
                Скануйте товар або скористайтесь пошуком
              </div>
            ) : (
              cart.map((l, idx) => {
                const pl = priced.lines[idx];
                const hasDiscount = pl.total < pl.regularTotal;
                return (
                <div
                  key={l.itemId}
                  onClick={() => setSelected(l.itemId)}
                  className={`grid cursor-pointer grid-cols-[1fr_9rem_8rem_8rem_3rem] items-center gap-3 border-b border-slate-800/60 px-5 py-3 text-lg ${
                    selected === l.itemId ? 'bg-brand-500/10' : 'hover:bg-slate-900'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{l.name}</span>
                    {(pl.labels.length > 0 || pl.benefitDiscountAmount > 0) && (
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-300">
                        {pl.labels.map((label) => (
                          <span key={label} className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300">
                            {label}
                          </span>
                        ))}
                        {pl.benefitDiscountAmount > 0 && (
                          <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-200">Пільга</span>
                        )}
                        <span>{pl.segments.map((s) => `${s.quantity} × ${formatMoney(s.unitPrice)}`).join(' + ')}</span>
                      </span>
                    )}
                  </span>
                  <span className="flex items-center justify-center gap-1">
                    <button
                      className="h-10 w-10 rounded-lg bg-slate-800 text-2xl hover:bg-slate-700"
                      onClick={(e) => {
                        e.stopPropagation();
                        changeCart((c) => setQuantity(c, l.itemId, l.quantity - 1));
                      }}
                    >
                      −
                    </button>
                    <input
                      key={l.quantity}
                      className="h-10 w-16 rounded-lg bg-slate-950 text-center"
                      inputMode="decimal"
                      defaultValue={l.quantity}
                      onClick={(e) => e.stopPropagation()}
                      onBlur={(e) => {
                        const n = Number(e.target.value.replace(',', '.'));
                        if (Number.isFinite(n) && n !== l.quantity) changeCart((c) => setQuantity(c, l.itemId, n));
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                      title={isWholeUnit(l.unit) ? 'шт.' : l.unit}
                    />
                    <button
                      className="h-10 w-10 rounded-lg bg-slate-800 text-2xl hover:bg-slate-700"
                      onClick={(e) => {
                        e.stopPropagation();
                        changeCart((c) => setQuantity(c, l.itemId, l.quantity + 1));
                      }}
                    >
                      +
                    </button>
                  </span>
                  <span className="text-right text-slate-400">
                    {hasDiscount ? <s className="text-slate-500">{formatMoney(l.price)}</s> : formatMoney(l.price)}
                  </span>
                  <span className={`text-right font-semibold ${hasDiscount ? 'text-amber-300' : ''}`}>
                    {hasDiscount && <s className="mr-2 text-sm font-normal text-slate-500">{formatMoney(pl.regularTotal)}</s>}
                    {formatMoney(pl.total)}
                  </span>
                  <button
                    className="h-10 w-10 rounded-lg text-xl text-rose-400 hover:bg-rose-500/10"
                    title="Видалити (Del)"
                    onClick={(e) => {
                      e.stopPropagation();
                      changeCart((c) => removeLine(c, l.itemId));
                    }}
                  >
                    ✕
                  </button>
                </div>
                );
              })
            )}
          </div>
          {toast && (
            <div
              className={`mx-5 mb-3 rounded-xl px-4 py-3 ${
                toast.tone === 'error' ? 'bg-rose-500/15 text-rose-300' : 'bg-slate-800 text-slate-200'
              }`}
            >
              {toast.text}
            </div>
          )}
        </section>

        {/* totals + actions */}
        <aside className="flex w-80 shrink-0 flex-col gap-4 overflow-auto border-l border-slate-800 bg-slate-900/50 p-5">
          {cameraOn && prefsLoaded && (
            <CameraPanel
              initialDeviceId={cameraDevice}
              paused={dialogOpen}
              onCode={onCameraCode}
              onDeviceChange={(id) => {
                setCameraDevice(id);
                saveCamera(true, id);
              }}
              onClose={toggleCamera}
            />
          )}
          <div>
            <p className="text-slate-400">Позицій: {cart.length}</p>
            {priced.savings > 0 && (
              <p className="mt-1 font-semibold text-amber-300">Знижки разом: −{formatMoney(priced.savings)}</p>
            )}
            {priced.benefitDiscountAmount > 0 && (
              <p className="mt-1 text-emerald-200">З них пільгова: −{formatMoney(priced.benefitDiscountAmount)}</p>
            )}
            <p className="mt-1 text-slate-400">До сплати</p>
            <p className="text-5xl font-extrabold text-brand-400">{formatMoney(total)}</p>
          </div>
          <button className="btn-primary py-5 text-2xl" disabled={!cart.length} onClick={() => openPayment('Cash')}>
            Готівка (F5)
          </button>
          <button className="btn-secondary py-5 text-2xl" disabled={!cart.length} onClick={() => openPayment('Card')}>
            Картка (F6)
          </button>
          <button className="btn-secondary" disabled={!cart.length && !member && !benefitGrant} onClick={openClear}>
            Очистити (F8)
          </button>
          <div className="mt-auto space-y-1 text-sm text-slate-500">
            <p>Зміна №{shift.shiftNumber || '—'}</p>
            <p>↑↓ вибір · +/− кількість · Del видалити</p>
            <p>F2 пошук · F3 камера · F4 клієнт · F5/F6 оплата · F8 очистити · F9 зміна · F10 черга · F12 вийти</p>
          </div>
        </aside>
      </div>

      {payment && submission.status !== 'completed' && (
        <PaymentDialog
          total={paymentQuote?.total ?? total}
          benefitDiscountAmount={paymentQuote?.benefitDiscountAmount}
          initialType={payment}
          submission={submission}
          onCancel={closePayment}
          onConfirm={confirmPayment}
        />
      )}
      {submission.status === 'completed' && submission.sale && (
        <ReceiptDialog sale={submission.sale} onDone={finishSale} />
      )}
      {confirmClear && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70">
          <div className="card w-full max-w-sm space-y-4 text-center">
            <p className="text-xl">Очистити кошик?</p>
            <div className="flex gap-3">
              <button className="btn-secondary flex-1" onClick={() => setConfirmClear(false)} autoFocus>
                Ні
              </button>
              <button
                className="btn-danger flex-1"
                onClick={() => {
                  changeCart(() => []);
                  setSelected(null);
                  setMember(null);
                  removeBenefit();
                  setConfirmClear(false);
                }}
              >
                Так
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
