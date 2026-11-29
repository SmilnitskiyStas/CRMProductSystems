"use client";
import { inputStyle, labelStyle } from "@/components/ui/fieldStyles";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Btn } from "@/components/ui/Btn";
import { useLoyaltySettings, useUpdateLoyaltySettings } from "../hooks/useLoyaltySettings";
import type { CustomerCodeFormat } from "../types";
import { resetAllBonusBalances } from "../api/loyaltySettings";
import { useCategories } from "@/features/inventory/hooks/useCategories";
import { useCatalogProducts, useCatalogProductsByIds } from "@/features/catalog/hooks/useCatalog";
import { CategoryExclusionTree } from "./CategoryExclusionTree";
import { ConfirmDialog } from "./ConfirmDialog";
import { useUnsavedChangesGuard } from "../hooks/useUnsavedChangesGuard";

// ── Style constants (matches PrroConfigModal / ChangePasswordForm conventions —
// this feature has no prior settings UI of its own, so it follows the closest existing
// analog: PrroSettingsController's frontend counterpart) ──────────────────────────────

const cardStyle: React.CSSProperties = {
  background: "#0D1117",
  border: "1px solid #1F2937",
  borderRadius: 12,
  padding: 24,
};

const hintStyle: React.CSSProperties = {
  color: "hsl(var(--muted-foreground))",
  fontSize: 11,
  marginTop: 4,
};

const fieldWrapStyle: React.CSSProperties = { marginTop: 16 };

const selectStyle: React.CSSProperties = {
  ...inputStyle,
  cursor: "pointer",
  appearance: "none",
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%236B7280' d='M6 8L1 3h10z'/%3E%3C/svg%3E\")",
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 12px center",
  paddingRight: 36,
};

interface FieldErrors {
  bonusUnitsPerCurrencyUnit?: string;
  redemptionCapPercent?: string;
  minRedemptionBalance?: string;
  codeTtlSeconds?: string;
}

/**
 * TASK-500: "Бонусна програма" card on the Consumer App page — the first (and today, only)
 * section of that page. All 5 pre-existing LoyaltyProgramSettings fields (never had a UI before
 * this task) plus the new `customerCodeFormat` field (TASK-499 backend contract). Numeric bounds
 * mirror LoyaltyService.UpsertSettingsAsync's server-side validation exactly (accrual/cap 0-100,
 * min balance >= 0, TTL 5-300s) so the client never round-trips an obviously-invalid value.
 */
export function BonusProgramSection({ section = "general" }: { section?: "general" | "expiration" | "exclusions" | "rewards" | "lifetime" }) {
  const t = useTranslations("Dashboard.consumerApp.bonusProgram");
  const locale = useLocale();
  const monthFormatter = new Intl.DateTimeFormat(locale, { month: "long" });
  const { data: settings, isLoading, isError } = useLoyaltySettings();
  const update = useUpdateLoyaltySettings();
  const categories = useCategories();

  const [isEnabled, setIsEnabled] = useState(false);
  const [accrualRatePercent, setAccrualRatePercent] = useState("3");
  const [bonusUnitsPerCurrencyUnit, setBonusUnitsPerCurrencyUnit] = useState("1");
  const [redemptionCapPercent, setRedemptionCapPercent] = useState("50");
  const [minRedemptionBalance, setMinRedemptionBalance] = useState("0");
  const [codeTtlSeconds, setCodeTtlSeconds] = useState("30");
  const [customerCodeFormat, setCustomerCodeFormat] = useState<CustomerCodeFormat>("barcode");
  const [annualResetEnabled, setAnnualResetEnabled] = useState(false);
  const [annualResetMonth, setAnnualResetMonth] = useState("1");
  const [annualResetDay, setAnnualResetDay] = useState("1");
  const [annualResetHour, setAnnualResetHour] = useState("0");
  const [bonusResetTimeZone, setBonusResetTimeZone] = useState("Europe/Kyiv");
  const [bonusExclusionsEnabled, setBonusExclusionsEnabled] = useState(false);
  const [exclusionsApplyToAccrual, setExclusionsApplyToAccrual] = useState(true);
  const [exclusionsApplyToRedemption, setExclusionsApplyToRedemption] = useState(true);
  const [excludeDiscountedItems, setExcludeDiscountedItems] = useState(false);
  const [excludedCategoryIds, setExcludedCategoryIds] = useState<string[]>([]);
  const [excludedProductIds, setExcludedProductIds] = useState<string[]>([]);
  const [welcomeRewardEnabled, setWelcomeRewardEnabled] = useState(false);
  const [welcomeRewardAmount, setWelcomeRewardAmount] = useState("0");
  const [firstPurchaseRewardEnabled, setFirstPurchaseRewardEnabled] = useState(false);
  const [firstPurchaseRewardAmount, setFirstPurchaseRewardAmount] = useState("0");
  const [bonusLifetimeEnabled, setBonusLifetimeEnabled] = useState(false);
  const [bonusLifetimeDays, setBonusLifetimeDays] = useState("365");
  const [productSearch, setProductSearch] = useState("");
  const products = useCatalogProducts({ search: productSearch || undefined });
  const selectedProducts = useCatalogProductsByIds(excludedProductIds);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [isResetting, setIsResetting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // Pre-fill from whatever GetSettingsAsync returned — including its own proposed defaults
  // (3%/50%/0/30s/barcode, enabled) for a tenant that never saved a row, so this effect needs
  // no separate "is this new" branch of its own.
  useEffect(() => {
    if (!settings) return;
    setIsEnabled(settings.isEnabled);
    setAccrualRatePercent(String(settings.accrualRatePercent));
    setBonusUnitsPerCurrencyUnit(String(settings.bonusUnitsPerCurrencyUnit ?? 1));
    setRedemptionCapPercent(String(settings.redemptionCapPercent));
    setMinRedemptionBalance(String(settings.minRedemptionBalance));
    setCodeTtlSeconds(String(settings.codeTtlSeconds));
    setCustomerCodeFormat(settings.customerCodeFormat);
    if (settings.annualBonusResetEnabled !== undefined) setAnnualResetEnabled(settings.annualBonusResetEnabled);
    if (settings.annualBonusResetMonth !== undefined) setAnnualResetMonth(String(settings.annualBonusResetMonth));
    if (settings.annualBonusResetDay !== undefined) setAnnualResetDay(String(settings.annualBonusResetDay));
    if (settings.annualBonusResetHour !== undefined) setAnnualResetHour(String(settings.annualBonusResetHour));
    if (settings.bonusResetTimeZone !== undefined) setBonusResetTimeZone(settings.bonusResetTimeZone);
    if (settings.bonusExclusionsEnabled !== undefined) setBonusExclusionsEnabled(settings.bonusExclusionsEnabled);
    if (settings.exclusionsApplyToAccrual !== undefined) setExclusionsApplyToAccrual(settings.exclusionsApplyToAccrual);
    if (settings.exclusionsApplyToRedemption !== undefined) setExclusionsApplyToRedemption(settings.exclusionsApplyToRedemption);
    if (settings.excludeDiscountedItems !== undefined) setExcludeDiscountedItems(settings.excludeDiscountedItems);
    if (settings.excludedCategoryIds !== undefined) setExcludedCategoryIds(settings.excludedCategoryIds);
    if (settings.excludedProductIds !== undefined) setExcludedProductIds(settings.excludedProductIds);
    if (settings.welcomeRewardEnabled !== undefined) setWelcomeRewardEnabled(settings.welcomeRewardEnabled);
    if (settings.welcomeRewardAmount !== undefined) setWelcomeRewardAmount(String(settings.welcomeRewardAmount));
    if (settings.firstPurchaseRewardEnabled !== undefined) setFirstPurchaseRewardEnabled(settings.firstPurchaseRewardEnabled);
    if (settings.firstPurchaseRewardAmount !== undefined) setFirstPurchaseRewardAmount(String(settings.firstPurchaseRewardAmount));
    if (settings.bonusLifetimeEnabled !== undefined) setBonusLifetimeEnabled(settings.bonusLifetimeEnabled);
    if (settings.bonusLifetimeDays !== undefined) setBonusLifetimeDays(String(settings.bonusLifetimeDays));
  }, [settings]);

  function validate(): boolean {
    const e: FieldErrors = {};
    const cap = Number(redemptionCapPercent);
    const conversionRate = Number(bonusUnitsPerCurrencyUnit);
    const minBalance = Number(minRedemptionBalance);
    const ttl = Number(codeTtlSeconds);

    if (!Number.isInteger(conversionRate) || conversionRate < 1 || conversionRate > 1_000_000) {
      e.bonusUnitsPerCurrencyUnit = t("conversionRateError");
    }
    if (!Number.isFinite(cap) || cap < 0 || cap > 100) {
      e.redemptionCapPercent = t("percentRangeError");
    }
    if (!Number.isFinite(minBalance) || minBalance < 0) {
      e.minRedemptionBalance = t("nonNegativeError");
    }
    if (!Number.isInteger(ttl) || ttl < 5 || ttl > 300) {
      e.codeTtlSeconds = t("ttlRangeError");
    }

    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function clearError(field: keyof FieldErrors) {
    setErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate() || update.isPending) return;

    try {
      await update.mutateAsync({
        isEnabled,
        accrualRatePercent: Number(accrualRatePercent),
        bonusUnitsPerCurrencyUnit: Number(bonusUnitsPerCurrencyUnit),
        redemptionCapPercent: Number(redemptionCapPercent),
        minRedemptionBalance: Number(minRedemptionBalance),
        codeTtlSeconds: Number(codeTtlSeconds),
        customerCodeFormat,
        annualBonusResetEnabled: annualResetEnabled,
        annualBonusResetMonth: Number(annualResetMonth),
        annualBonusResetDay: Number(annualResetDay),
        annualBonusResetHour: Number(annualResetHour),
        bonusResetTimeZone,
        bonusExclusionsEnabled,
        exclusionsApplyToAccrual,
        exclusionsApplyToRedemption,
        excludeDiscountedItems,
        excludedCategoryIds,
        excludedProductIds,
        welcomeRewardEnabled, welcomeRewardAmount: Number(welcomeRewardAmount),
        firstPurchaseRewardEnabled, firstPurchaseRewardAmount: Number(firstPurchaseRewardAmount),
        profileCompletionRewardEnabled: false, profileCompletionRewardAmount: 0,
        reviewRewardEnabled: false, reviewRewardAmount: 0,
        bonusLifetimeEnabled, bonusLifetimeDays: Number(bonusLifetimeDays),
      });
      toast.success(t("saveSuccess"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("saveError"));
    }
  }

  async function handleResetAll() {
    setIsResetting(true);
    try { const result = await resetAllBonusBalances(); toast.success(t("resetSuccess", { count: result.affectedMemberships })); setShowResetConfirm(false); }
    catch (err) { toast.error(err instanceof Error ? err.message : t("resetError")); }
    finally { setIsResetting(false); }
  }

  const currentFingerprint = JSON.stringify({ isEnabled, bonusUnitsPerCurrencyUnit, redemptionCapPercent, minRedemptionBalance, codeTtlSeconds, customerCodeFormat, annualResetEnabled, annualResetMonth, annualResetDay, annualResetHour, bonusResetTimeZone, bonusExclusionsEnabled, exclusionsApplyToAccrual, exclusionsApplyToRedemption, excludeDiscountedItems, excludedCategoryIds: [...excludedCategoryIds].sort(), excludedProductIds: [...excludedProductIds].sort(), welcomeRewardEnabled, welcomeRewardAmount, firstPurchaseRewardEnabled, firstPurchaseRewardAmount, bonusLifetimeEnabled, bonusLifetimeDays });
  const savedFingerprint = settings ? JSON.stringify({ isEnabled: settings.isEnabled, bonusUnitsPerCurrencyUnit: String(settings.bonusUnitsPerCurrencyUnit ?? 1), redemptionCapPercent: String(settings.redemptionCapPercent), minRedemptionBalance: String(settings.minRedemptionBalance), codeTtlSeconds: String(settings.codeTtlSeconds), customerCodeFormat: settings.customerCodeFormat, annualResetEnabled: settings.annualBonusResetEnabled ?? false, annualResetMonth: String(settings.annualBonusResetMonth ?? 1), annualResetDay: String(settings.annualBonusResetDay ?? 1), annualResetHour: String(settings.annualBonusResetHour ?? 0), bonusResetTimeZone: settings.bonusResetTimeZone ?? "Europe/Kyiv", bonusExclusionsEnabled: settings.bonusExclusionsEnabled ?? false, exclusionsApplyToAccrual: settings.exclusionsApplyToAccrual ?? true, exclusionsApplyToRedemption: settings.exclusionsApplyToRedemption ?? true, excludeDiscountedItems: settings.excludeDiscountedItems ?? false, excludedCategoryIds: [...(settings.excludedCategoryIds ?? [])].sort(), excludedProductIds: [...(settings.excludedProductIds ?? [])].sort(), welcomeRewardEnabled: settings.welcomeRewardEnabled ?? false, welcomeRewardAmount: String(settings.welcomeRewardAmount ?? 0), firstPurchaseRewardEnabled: settings.firstPurchaseRewardEnabled ?? false, firstPurchaseRewardAmount: String(settings.firstPurchaseRewardAmount ?? 0), bonusLifetimeEnabled: settings.bonusLifetimeEnabled ?? false, bonusLifetimeDays: String(settings.bonusLifetimeDays ?? 365) }) : currentFingerprint;
  useUnsavedChangesGuard(currentFingerprint !== savedFingerprint, t("unsavedChanges"));

  if (isLoading) {
    return (
      <div style={{ ...cardStyle, color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{t("loading")}</div>
    );
  }

  if (isError) {
    return (
      <div style={{ ...cardStyle, color: "#F87171", fontSize: 13 }}>{t("loadError")}</div>
    );
  }

  return (
    <div style={cardStyle}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <span style={{ fontSize: 24 }}>🎁</span>
        <div>
          <h2 style={{ color: "#E8EDF5", fontSize: 15, fontWeight: 700, margin: 0 }}>
            {t(section === "general" ? "title" : `${section}Title`)}
          </h2>
          <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 12, margin: 0, marginTop: 3 }}>
            {t(section === "general" ? "subtitle" : `${section}Subtitle`)}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        {section === "general" && <>
        {/* Enabled toggle */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 500 }}>
              {t("enabledLabel")}
            </div>
            <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, marginTop: 2 }}>
              {t("enabledHint")}
            </div>
          </div>
          <Switch checked={isEnabled} onCheckedChange={setIsEnabled} />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "0 16px",
          }}
        >
          <div style={fieldWrapStyle}>
            <label htmlFor="bonus-units-per-currency-unit" style={labelStyle}>{t("conversionRateLabel")}</label>
            <input
              id="bonus-units-per-currency-unit"
              aria-describedby="bonus-conversion-rate-hint"
              type="number"
              min={1}
              max={1_000_000}
              step={1}
              value={bonusUnitsPerCurrencyUnit}
              onChange={(e) => {
                setBonusUnitsPerCurrencyUnit(e.target.value);
                clearError("bonusUnitsPerCurrencyUnit");
              }}
              style={{ ...inputStyle, borderColor: errors.bonusUnitsPerCurrencyUnit ? "#EF4444" : "#374151" }}
            />
            {errors.bonusUnitsPerCurrencyUnit && <p style={{ ...hintStyle, color: "#EF4444" }}>{errors.bonusUnitsPerCurrencyUnit}</p>}
            <p id="bonus-conversion-rate-hint" style={hintStyle}>{t("conversionRateHint")}</p>
          </div>

        {/* Redemption cap */}
          <div style={fieldWrapStyle}>
          <label style={labelStyle}>{t("redemptionCapLabel")}</label>
          <input
            type="number"
            min={0}
            max={100}
            step="0.1"
            value={redemptionCapPercent}
            onChange={(e) => {
              setRedemptionCapPercent(e.target.value);
              clearError("redemptionCapPercent");
            }}
            style={{
              ...inputStyle,
              borderColor: errors.redemptionCapPercent ? "#EF4444" : "#374151",
            }}
          />
          {errors.redemptionCapPercent && (
            <p style={{ ...hintStyle, color: "#EF4444" }}>{errors.redemptionCapPercent}</p>
          )}
          <p style={hintStyle}>{t("redemptionCapHint")}</p>
          </div>

        {/* Min redemption balance */}
          <div style={fieldWrapStyle}>
          <label style={labelStyle}>{t("minRedemptionBalanceLabel")}</label>
          <input
            type="number"
            min={0}
            step="0.01"
            value={minRedemptionBalance}
            onChange={(e) => {
              setMinRedemptionBalance(e.target.value);
              clearError("minRedemptionBalance");
            }}
            style={{
              ...inputStyle,
              borderColor: errors.minRedemptionBalance ? "#EF4444" : "#374151",
            }}
          />
          {errors.minRedemptionBalance && (
            <p style={{ ...hintStyle, color: "#EF4444" }}>{errors.minRedemptionBalance}</p>
          )}
          <p style={hintStyle}>{t("minRedemptionBalanceHint")}</p>
          </div>

        {/* Code TTL */}
          <div style={fieldWrapStyle}>
          <label style={labelStyle}>{t("codeTtlLabel")}</label>
          <input
            type="number"
            min={5}
            max={300}
            step="1"
            value={codeTtlSeconds}
            onChange={(e) => {
              setCodeTtlSeconds(e.target.value);
              clearError("codeTtlSeconds");
            }}
            style={{
              ...inputStyle,
              borderColor: errors.codeTtlSeconds ? "#EF4444" : "#374151",
            }}
          />
          {errors.codeTtlSeconds && (
            <p style={{ ...hintStyle, color: "#EF4444" }}>{errors.codeTtlSeconds}</p>
          )}
          <p style={hintStyle}>{t("codeTtlHint")}</p>
          </div>

        {/* Customer code format (TASK-500) */}
          <div style={fieldWrapStyle}>
          <label style={labelStyle}>{t("codeFormatLabel")}</label>
          <select
            value={customerCodeFormat}
            onChange={(e) => setCustomerCodeFormat(e.target.value as CustomerCodeFormat)}
            style={selectStyle}
          >
            <option value="qr">{t("codeFormatQr")}</option>
            <option value="barcode">{t("codeFormatBarcode")}</option>
          </select>
          <p style={hintStyle}>{t("codeFormatHint")}</p>
          </div>
        </div>
        </>}

        {section === "expiration" && <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
            <div><div style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 600 }}>{t("annualResetLabel")}</div><p style={hintStyle}>{t("annualResetHint")}</p></div>
            <Switch checked={annualResetEnabled} onCheckedChange={setAnnualResetEnabled} />
          </div>
          {annualResetEnabled && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 240px))", gap: 12, marginTop: 16 }}>
            <div><label style={labelStyle}>{t("month")}</label><select value={annualResetMonth} onChange={(e) => setAnnualResetMonth(e.target.value)} style={selectStyle}>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthFormatter.format(new Date(2024, i, 1))}</option>)}</select></div>
            <div><label style={labelStyle}>{t("day")}</label><input type="number" min={1} max={31} value={annualResetDay} onChange={(e) => setAnnualResetDay(e.target.value)} style={inputStyle} /></div>
            <div><label style={labelStyle}>{t("resetHour")}</label><select value={annualResetHour} onChange={(e) => setAnnualResetHour(e.target.value)} style={selectStyle}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, "0")}:00</option>)}</select></div>
            <div><label style={labelStyle}>{t("timeZone")}</label><select value={bonusResetTimeZone} onChange={(e) => setBonusResetTimeZone(e.target.value)} style={selectStyle}><option value="Europe/Kyiv">{t("kyiv")}</option><option value="Europe/Warsaw">{t("warsaw")}</option><option value="Europe/Berlin">{t("berlin")}</option><option value="UTC">UTC</option></select></div>
          </div>}
          {settings?.lastAnnualBonusResetYear && <p style={hintStyle}>{t("lastReset", { year: settings.lastAnnualBonusResetYear })}</p>}
          <div style={{ marginTop: 16 }}><Btn type="button" variant="ghost" disabled={isResetting} onClick={() => setShowResetConfirm(true)}>{isResetting ? t("resetPending") : t("resetNow")}</Btn></div>
        </div>}

        {section === "exclusions" && <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}><div><div style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 600 }}>{t("exclusionsEnabled")}</div><p style={hintStyle}>{t("exclusionsHint")}</p></div><Switch checked={bonusExclusionsEnabled} onCheckedChange={setBonusExclusionsEnabled} /></div>
          {bonusExclusionsEnabled && <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, marginTop: 18 }}>
              <Requirement checked={exclusionsApplyToAccrual} onChange={setExclusionsApplyToAccrual} title={t("excludeAccrual")} />
              <Requirement checked={exclusionsApplyToRedemption} onChange={setExclusionsApplyToRedemption} title={t("excludeRedemption")} />
              <Requirement checked={excludeDiscountedItems} onChange={setExcludeDiscountedItems} title={t("excludeDiscounted")} />
            </div>
            <div style={{ marginTop: 20 }}><label style={labelStyle}>{t("excludedCategories")}</label><CategoryExclusionTree categories={categories.data ?? []} selectedIds={excludedCategoryIds} onChange={setExcludedCategoryIds} /></div>
            <div style={{ marginTop: 20 }}><label style={labelStyle}>{t("excludedProducts")}</label><div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>{(selectedProducts.data ?? []).map((product) => <span key={product.id} style={{ display: "flex", alignItems: "center", gap: 6, background: "#161B26", border: "1px solid #374151", color: "#D1D5DB", borderRadius: 7, padding: "6px 8px", fontSize: 12 }}>{product.name}<button type="button" aria-label={t("removeProduct")} onClick={() => setExcludedProductIds((current) => current.filter((id) => id !== product.id))} style={{ border: 0, background: "transparent", color: "var(--text-secondary)", cursor: "pointer", padding: 0, display: "flex" }}><X size={13} /></button></span>)}</div><input value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder={t("searchProduct")} style={inputStyle} />{productSearch && <div style={{ maxHeight: 220, overflowY: "auto", marginTop: 6 }}>{(products.data ?? []).filter((product) => !excludedProductIds.includes(product.id)).slice(0, 12).map((product) => <button type="button" key={product.id} onClick={() => { setExcludedProductIds((current) => [...current, product.id]); setProductSearch(""); }} style={{ width: "100%", textAlign: "left", border: 0, borderBottom: "1px solid #1F2937", background: "#0D1117", color: "#D1D5DB", padding: "9px 10px", cursor: "pointer" }}>{product.name}</button>)}</div>}</div>
          </>}
        </div>}

        {section === "rewards" && <div style={{ display: "grid", gap: 12 }}>
          <RewardSetting title={t("welcomeReward")} hint={t("welcomeRewardHint")} enabled={welcomeRewardEnabled} onEnabled={setWelcomeRewardEnabled} amount={welcomeRewardAmount} onAmount={setWelcomeRewardAmount} />
          <RewardSetting title={t("firstPurchaseReward")} hint={t("firstPurchaseRewardHint")} enabled={firstPurchaseRewardEnabled} onEnabled={setFirstPurchaseRewardEnabled} amount={firstPurchaseRewardAmount} onAmount={setFirstPurchaseRewardAmount} />
        </div>}

        {section === "lifetime" && <div><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}><div><div style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 600 }}>{t("lifetimeEnabled")}</div><p style={hintStyle}>{t("lifetimeHint")}</p></div><Switch checked={bonusLifetimeEnabled} onCheckedChange={setBonusLifetimeEnabled} /></div>{bonusLifetimeEnabled && <div style={{ marginTop: 16, maxWidth: 260 }}><label style={labelStyle}>{t("lifetimeDays")}</label><input type="number" min={1} max={3650} value={bonusLifetimeDays} onChange={(e) => setBonusLifetimeDays(e.target.value)} style={inputStyle} /><p style={hintStyle}>{t("lifetimeRedemptionHint")}</p></div>}</div>}

        {/* Actions */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginTop: 24,
            paddingTop: 20,
            borderTop: "1px solid #1F2937",
          }}
        >
          <Btn type="submit" disabled={update.isPending}>
            {update.isPending ? t("savingButton") : t("saveButton")}
          </Btn>
          {settings?.updatedAt && (
            <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 12 }}>
              {t("lastUpdatedPrefix")} {new Date(settings.updatedAt).toLocaleString(locale)}
            </span>
          )}
        </div>
      </form>
      {showResetConfirm && <ConfirmDialog title={t("resetConfirmTitle")} description={t("resetConfirmDescription")} confirmLabel={isResetting ? t("resetPending") : t("resetConfirmAction")} cancelLabel={t("cancel")} variant="danger" pending={isResetting} onConfirm={handleResetAll} onClose={() => setShowResetConfirm(false)} />}
    </div>
  );
}

function Requirement({ checked, onChange, title }: { checked: boolean; onChange: (checked: boolean) => void; title: string }) { return <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#161B26", borderRadius: 8, padding: 12 }}><Switch checked={checked} onCheckedChange={onChange} /><span style={{ color: "#D1D5DB", fontSize: 12 }}>{title}</span></div>; }
function RewardSetting({ title, hint: text, enabled, onEnabled, amount, onAmount }: { title: string; hint: string; enabled: boolean; onEnabled: (value: boolean) => void; amount: string; onAmount: (value: string) => void }) {
  const t = useTranslations("Dashboard.consumerApp.bonusProgram");
  return <div style={{ background: "#161B26", border: "1px solid #293241", borderRadius: 9, padding: 14 }}><div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><div><div style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 600 }}>{title}</div><p style={hintStyle}>{text}</p></div><Switch checked={enabled} onCheckedChange={onEnabled} /></div>{enabled && <div style={{ marginTop: 10, maxWidth: 240 }}><label style={labelStyle}>{t("rewardAmount")}</label><input type="number" min={0} step="0.01" value={amount} onChange={(e) => onAmount(e.target.value)} style={inputStyle} /></div>}</div>; }
