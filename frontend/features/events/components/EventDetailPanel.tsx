"use client";

import { useMemo, useState } from "react";
import { BarChart3, Package, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useProductsByIds } from "@/features/inventory/hooks/useProducts";
import type { StoreDto } from "@/features/stores/types";
import { useAnalyticsReports } from "@/features/analytics/hooks/useAnalyticsReports";
import { useRemoveCoefficient, useUpdateCoefficient } from "../hooks/useEvents";
import type { DemandEvent, EventCoefficient } from "../types";
import { parseEventPromoPrice, resolveEventWindowForYear } from "../utils";
import { EventProductPicker } from "./EventProductPicker";
import { LinkedProductSalesCard } from "./LinkedProductSalesCard";

export type EventProductDraft = {
  productId: string;
  name?: string;
  priceRetail?: number | null;
  coefficient: string;
  promoPrice: string;
};

export function getLinkedProductRules(event: DemandEvent | null) {
  const coefficients = new Map<string, EventCoefficient>();
  for (const coefficient of event?.coefficients ?? []) {
    const { scopeType, scopeId } = coefficient;
    if (scopeType === "product" && scopeId && !coefficients.has(scopeId)) {
      coefficients.set(scopeId, coefficient);
    }
  }
  return coefficients;
}

export function isValidEventCoefficient(value: string) {
  const coefficient = Number(value);
  return Number.isFinite(coefficient) && coefficient >= 0.01 && coefficient <= 10;
}

type Props = {
  event: DemandEvent | null;
  products: EventProductDraft[];
  onProductsChange: (products: EventProductDraft[]) => void;
  stores: StoreDto[];
  referenceDateIso: string;
  isPending: boolean;
};

const inputClass = "rounded-md border border-border bg-card px-2 py-1.5 text-sm text-foreground";

export function EventDetailPanel({ event, products, onProductsChange, stores, referenceDateIso, isPending }: Props) {
  const t = useTranslations("Dashboard.events.dayDetail");
  const form = useTranslations("Dashboard.events.eventForm.coefficientEditor");
  const inventory = useTranslations("Dashboard.inventory.fields");
  const locale = useLocale();
  const retailPrice = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "UAH",
    currencyDisplay: "narrowSymbol",
  });
  const { canReadProductTrend } = useAnalyticsReports();
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const legacy = event?.coefficients.filter((coefficient) => coefficient.scopeType !== "product" || !coefficient.scopeId) ?? [];
  const update = useUpdateCoefficient();
  const remove = useRemoveCoefficient();

  const linked = useMemo(() => getLinkedProductRules(event), [event]);
  const productIds = useMemo(() => Array.from(linked.keys()), [linked]);
  const { data } = useProductsByIds(productIds);
  const catalogById = new Map(data?.map((product) => [product.id, product]));
  const analyticsStoreId = event?.scope === "stores"
    ? (event.storeIds.includes(selectedStoreId) ? selectedStoreId : event.storeIds[0])
    : event?.storeId ?? undefined;

  const today = new Date().toLocaleDateString("sv-SE");
  const referenceDate = referenceDateIso || today;
  const window = event ? resolveEventWindowForYear(event, referenceDate) : null;
  const { from, to } = window ?? {};
  const future = !!from && from > today;

  return (
    <div className="grid min-w-0 gap-4">
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="event-products">
        <h2 id="event-products" className="flex items-center gap-2 text-base font-semibold">
          <Package size={17} aria-hidden /> {t("linkedProductsTitle")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("coefficientHelp")}</p>
        <p className="mb-3 mt-1 text-sm text-muted-foreground">{t("promoPriceHelp")}</p>
        <fieldset disabled={isPending} className="grid min-w-0 gap-3">
          {products.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {products.map((product) => {
                const catalogProduct = catalogById.get(product.productId);
                const name = catalogProduct?.name ?? product.name ?? t("unresolvedProduct");
                const price = catalogProduct ? catalogProduct.priceRetail : product.priceRetail;
                const valid = isValidEventCoefficient(product.coefficient);
                const promo = parseEventPromoPrice(product.promoPrice);
                const priceValid = !Number.isNaN(promo);
                const groups = linked.get(product.productId)?.storePrices;
                return (
                  <li key={product.productId} className="grid gap-2 p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium">{name}</div>
                        {price !== undefined && (
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            {inventory("priceRetail")} · <span className="font-medium tabular-nums text-foreground">
                              {price === null ? "—" : retailPrice.format(price)}
                            </span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        title={t("removeProductTooltip")}
                        aria-label={`${t("removeProductTooltip")} · ${name}`}
                        className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => onProductsChange(products.filter((row) => row.productId !== product.productId))}
                      >
                        <X size={15} />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {groups?.length ? (
                        <div className="grid gap-1 text-xs text-muted-foreground">
                          <p>{t("promoStoreGroups")}</p>
                          {groups.map((group, index) => (
                            <p key={index}>
                              <strong className="text-foreground">{retailPrice.format(group.price)}</strong>
                              {" · "}{group.storeIds.map((id) => stores.find((store) => store.id === id)?.name ?? id).join(", ")}
                            </p>
                          ))}
                        </div>
                      ) : <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">
                        {t("promoPriceCurrency")}
                        <input
                          inputMode="decimal"
                          placeholder="—"
                          value={product.promoPrice}
                          aria-label={`${t("promoPriceCurrency")} · ${name}`}
                          aria-invalid={!priceValid}
                          className={`${inputClass} min-w-0 aria-invalid:border-red-500`}
                          onChange={(e) => {
                            const promoPrice = e.target.value;
                            onProductsChange(products.map((row) => row.productId === product.productId ? { ...row, promoPrice } : row));
                          }}
                        />
                        {!priceValid && <span className="text-red-400">{t("promoPriceRange")}</span>}
                      </label>}
                      <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">
                        {t("coefficientInputLabel")}
                        <input
                          type="number" min={0.01} max={10} step={0.01}
                          value={product.coefficient}
                          aria-label={`${t("coefficientInputLabel")} · ${name}`}
                          aria-invalid={!valid}
                          className={`${inputClass} min-w-0 aria-invalid:border-red-500`}
                          onChange={(e) => {
                            const coefficient = e.target.value;
                            onProductsChange(products.map((row) => row.productId === product.productId ? { ...row, coefficient } : row));
                          }}
                        />
                        {!valid && <span className="text-red-400">{t("coefficientRange")}</span>}
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <EventProductPicker
            excludeIds={products.map(({ productId }) => productId)}
            onPick={(product) => onProductsChange([...products, {
              productId: product.id,
              name: product.name,
              priceRetail: product.priceRetail,
              coefficient: "1.5",
              promoPrice: "",
            }])}
          />
        </fieldset>

        {event && legacy.length > 0 && (
          <details className="mt-4 border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-medium">{t("existingRules")}</summary>
            <ul className="mt-2 divide-y divide-border">
              {legacy.map((rule) => (
                <li key={rule.id} className="flex items-center gap-2 py-2 text-sm">
                  <span className="flex-1">
                    {form(`scopeTypes.${rule.scopeType}`)} · {rule.scopeId ?? t("inactiveRule")}
                  </span>
                  {rule.scopeId && (
                    <input
                      type="number" min={0.01} max={10} step={0.01}
                      key={rule.coefficient}
                      defaultValue={rule.coefficient}
                      disabled={isPending || update.isPending || remove.isPending}
                      aria-label={t("coefficientInputLabel")}
                      className={`${inputClass} w-20`}
                      onBlur={(e) => {
                        const input = e.currentTarget;
                        if (!isValidEventCoefficient(input.value)) {
                          input.value = String(rule.coefficient);
                          toast.error(t("coefficientRange"));
                          return;
                        }
                        const coefficient = Number(input.value);
                        if (coefficient === rule.coefficient) return;
                        update.mutate({ eventId: event.id, coefId: rule.id, coefficient }, {
                          onError: (error) => {
                            input.value = String(rule.coefficient);
                            toast.error(error.message);
                          },
                          onSuccess: () => toast.success(t("toastCoefficientUpdated")),
                        });
                      }}
                    />
                  )}
                  <button
                    type="button"
                    aria-label={t("removeRule")}
                    title={t("removeRule")}
                    disabled={isPending || update.isPending || remove.isPending}
                    className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => remove.mutate({ eventId: event.id, coefId: rule.id }, {
                      onError: (error) => toast.error(error.message),
                    })}
                  >
                    <X size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {event && (
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="event-performance">
          <h2 id="event-performance" className="flex items-center gap-2 text-base font-semibold">
            <BarChart3 size={17} aria-hidden /> {t("performanceTitle")}
          </h2>
          {canReadProductTrend ? (
            <>
              <p className="mb-3 mt-1 text-sm text-muted-foreground">{t("performanceHelp")}</p>
              {event.scope === "stores" && event.storeIds.length > 1 && (
                <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  {t("storeLabel")}
                  <select className={inputClass} value={analyticsStoreId} onChange={(e) => setSelectedStoreId(e.target.value)}>
                    {event.storeIds.map((id) => (
                      <option key={id} value={id}>{stores.find((store) => store.id === id)?.name ?? id}</option>
                    ))}
                  </select>
                </label>
              )}
              {future && (
                <p className="text-sm text-muted-foreground">{t("performanceFuture", { date: from ?? "" })}</p>
              )}
              {!future && to && to >= today && <p className="mb-3 text-sm text-muted-foreground">{t("performancePartial")}</p>}
              {productIds.length === 0 && <p className="text-sm text-muted-foreground">{t("salesComparisonEmpty")}</p>}
              <div className="mt-2 grid gap-2.5">
                {productIds.map((id) => (
                  <LinkedProductSalesCard
                    key={id}
                    productId={id}
                    productName={catalogById.get(id)?.name ?? t("unresolvedProduct")}
                    promoPrice={linked.get(id)?.storePrices?.find((group) =>
                      analyticsStoreId && group.storeIds.includes(analyticsStoreId))?.price ?? linked.get(id)?.promoPrice}
                    future={future}
                    referenceDateIso={referenceDate}
                    event={event}
                    storeId={analyticsStoreId}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{t("performanceUnavailable")}</p>
          )}
        </section>
      )}
    </div>
  );
}
