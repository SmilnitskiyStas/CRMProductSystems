"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn } from "@/components/ui/Btn";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";

type BenefitSettings = {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  storeIds: string[];
  discountPercent: number;
  stackWithLoyaltyDiscount: boolean;
  allowBonusRedemption: boolean;
  allowBonusAccrual: boolean;
};

type Configuration = {
  codes: BenefitSettings[];
  stores: { id: string; name: string }[];
  canUseAllStores: boolean;
};

type Editor = Omit<BenefitSettings, "id" | "startsAt" | "endsAt" | "discountPercent"> & {
  id?: string;
  startsAt: string;
  endsAt: string;
  allStores: boolean;
  discountPercent: string;
};

const endpoint = "/api/pos-benefit-codes";
const queryKey = ["pos-benefit-codes"];
const emptyEditor: Editor = {
  code: "", name: "", enabled: true, startsAt: "", endsAt: "", storeIds: [], allStores: false,
  discountPercent: "0", stackWithLoyaltyDiscount: false, allowBonusRedemption: true, allowBonusAccrual: true,
};

function dateInputValue(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function BenefitCodes() {
  const t = useTranslations("Dashboard.benefitCodes");
  const locale = useLocale();
  const client = useQueryClient();
  const query = useQuery({ queryKey, queryFn: () => api.get<Configuration>(endpoint) });
  const [editor, setEditor] = useState<Editor | null>(null);
  const [validation, setValidation] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: ({ id, allStores, startsAt, endsAt, discountPercent, ...rest }: Editor) => {
      const body = {
        ...rest,
        name: rest.name.trim(),
        storeIds: allStores ? [] : rest.storeIds,
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        discountPercent: Number(discountPercent),
      };
      return id ? api.put<BenefitSettings>(`${endpoint}/${id}`, body) : api.post<BenefitSettings>(endpoint, body);
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
      setEditor(null);
    },
  });

  function start(next: Editor | null) {
    mutation.reset();
    setValidation(null);
    setEditor(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || mutation.isPending) return;
    const percent = Number(editor.discountPercent);
    if (!editor.discountPercent.trim() || !Number.isFinite(percent) || percent < 0 || percent > 100
      || Math.round(percent * 100) / 100 !== percent) return setValidation(t("discountInvalid"));
    if (!editor.allStores && !editor.storeIds.length) return setValidation(t("chooseStores"));
    if (editor.startsAt && editor.endsAt && new Date(editor.startsAt) >= new Date(editor.endsAt))
      return setValidation(t("dateOrder"));
    setValidation(null);
    mutation.mutate(editor);
  }

  const date = (iso: string) => new Date(iso).toLocaleString(locale);
  const discount = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 });
  const stores = query.data?.stores ?? [];
  const error = mutation.error;
  const saveError = error instanceof ApiError && error.status === 409 ? t("conflict") : error ? t("saveError") : null;

  return (
    <section className="mt-8 space-y-4 border-t border-border pt-6" aria-labelledby="benefit-codes-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="benefit-codes-title" className="text-xl font-semibold">{t("title")}</h2>
        <Btn onClick={() => start({ ...emptyEditor })} disabled={!query.data || editor !== null}>{t("add")}</Btn>
      </div>
      {query.isPending && <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>}
      {query.isError && <p role="alert" className="text-sm text-destructive">{t("loadError")}</p>}
      {editor && (
        <form onSubmit={submit} className="space-y-4 rounded-lg border border-border p-4">
          <fieldset disabled={mutation.isPending} className="space-y-4">
            <legend className="font-semibold">{editor.id ? t("edit") : t("add")}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                {t("code")}
                <Input value={editor.code} placeholder="54455" inputMode="numeric" pattern="[0-9]{4,12}" autoFocus
                  maxLength={12} required onChange={(e) => setEditor({ ...editor, code: e.target.value })} />
              </label>
              <label className="space-y-1 text-sm">
                {t("name")}
                <Input value={editor.name} maxLength={120} required
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })} />
              </label>
              <label className="space-y-1 text-sm">
                {t("starts")}
                <Input type="datetime-local" value={editor.startsAt}
                  onChange={(e) => setEditor({ ...editor, startsAt: e.target.value })} />
              </label>
              <label className="space-y-1 text-sm">
                {t("ends")}
                <Input type="datetime-local" value={editor.endsAt}
                  onChange={(e) => setEditor({ ...editor, endsAt: e.target.value })} />
              </label>
            </div>
            <p className="text-sm text-muted-foreground">{t("timeHint")}</p>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">{t("discountAndLoyalty")}</legend>
              <label className="block max-w-xs space-y-1 text-sm">
                {t("discountPercent")}
                <Input type="number" inputMode="decimal" min={0} max={100} step="0.01" required
                  value={editor.discountPercent} aria-describedby="benefit-discount-hint"
                  onChange={(e) => setEditor({ ...editor, discountPercent: e.target.value })} />
              </label>
              <p id="benefit-discount-hint" className="text-sm text-muted-foreground">{t("discountHint")}</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editor.stackWithLoyaltyDiscount}
                  aria-describedby="benefit-stacking-hint"
                  onChange={(e) => setEditor({ ...editor, stackWithLoyaltyDiscount: e.target.checked })} />
                {t("stackWithLoyaltyDiscount")}
              </label>
              <p id="benefit-stacking-hint" className="text-sm text-muted-foreground">
                {t(editor.stackWithLoyaltyDiscount ? "stackingHint" : "bestPriceHint")} {t("promotionComparisonHint")}
              </p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editor.allowBonusRedemption}
                  aria-describedby="benefit-bonus-hint"
                  onChange={(e) => setEditor({ ...editor, allowBonusRedemption: e.target.checked })} />
                {t("allowBonusRedemption")}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editor.allowBonusAccrual}
                  aria-describedby="benefit-bonus-hint"
                  onChange={(e) => setEditor({ ...editor, allowBonusAccrual: e.target.checked })} />
                {t("allowBonusAccrual")}
              </label>
              <p id="benefit-bonus-hint" className="text-sm text-muted-foreground">{t("bonusPolicyHint")}</p>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t("stores")}</legend>
              {query.data?.canUseAllStores && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={editor.allStores}
                    onChange={(e) => setEditor({ ...editor, allStores: e.target.checked })} />
                  {t("allStores")}
                </label>
              )}
              {!editor.allStores && stores.map((store) => (
                <label key={store.id} className="mr-4 inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={editor.storeIds.includes(store.id)} onChange={(e) => {
                    const storeIds = e.target.checked ? [...editor.storeIds, store.id] : editor.storeIds.filter((id) => id !== store.id);
                    setEditor({ ...editor, storeIds });
                  }} />
                  {store.name}
                </label>
              ))}
            </fieldset>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={editor.enabled}
                onChange={(e) => setEditor({ ...editor, enabled: e.target.checked })} />
              {t("enabled")}
            </label>
          </fieldset>
          {(validation || saveError) && <p role="alert" className="text-sm text-destructive">{validation || saveError}</p>}
          <div className="flex gap-2">
            <Btn type="submit" disabled={mutation.isPending}>{t(mutation.isPending ? "saving" : "save")}</Btn>
            <Btn variant="ghost" onClick={() => start(null)} disabled={mutation.isPending}>{t("cancel")}</Btn>
          </div>
        </form>
      )}
      {query.data?.codes.length === 0 && <p className="text-sm text-muted-foreground">{t("empty")}</p>}
      {query.data && query.data.codes.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {query.data.codes.map((item) => {
            const scope = item.storeIds.length
              ? item.storeIds.map((id) => stores.find((store) => store.id === id)?.name ?? t("unavailableStore")).join(", ")
              : t("allStores");
            return (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="space-y-1">
                  <p className="font-medium">{item.name} <code className="ml-2 text-muted-foreground">{item.code}</code></p>
                  <p className="text-sm text-muted-foreground">{scope} · {t(item.enabled ? "enabled" : "disabled")}</p>
                  <p className="text-sm text-muted-foreground">{t("discountValue", {
                    discount: discount.format((item.discountPercent ?? 0) / 100),
                  })}</p>
                  {item.startsAt && <p className="text-sm text-muted-foreground">{t("fromDate", { date: date(item.startsAt) })}</p>}
                  {item.endsAt && <p className="text-sm text-muted-foreground">{t("untilDate", { date: date(item.endsAt) })}</p>}
                  <p className="text-sm text-muted-foreground">{t("qrPayload")} <code>SGBEN1.{item.code}</code></p>
                </div>
                <Btn variant="ghost" size="sm" disabled={editor !== null} onClick={() => start({
                  ...item,
                  discountPercent: String(item.discountPercent ?? 0),
                  stackWithLoyaltyDiscount: item.stackWithLoyaltyDiscount ?? false,
                  allowBonusRedemption: item.allowBonusRedemption ?? true,
                  allowBonusAccrual: item.allowBonusAccrual ?? true,
                  allStores: item.storeIds.length === 0,
                  startsAt: dateInputValue(item.startsAt),
                  endsAt: dateInputValue(item.endsAt),
                })}>{t("edit")}</Btn>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
