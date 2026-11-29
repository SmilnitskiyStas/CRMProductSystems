"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Btn } from "@/components/ui/Btn";
import { Modal } from "@/components/ui/Modal";
import { useEvents, useSetStockEventPrice } from "@/features/events/hooks/useEvents";
import { parseEventPromoPrice } from "@/features/events/utils";
import { useStores } from "@/features/stores/hooks/useStores";
import { LocationsMultiSelectDropdown } from "@/features/users/components/LocationsMultiSelectDropdown";
import type { ProductStockDto } from "../types";
import type { DemandEvent } from "@/features/events/types";

type PriceGroup = { id: string; price: string; storeIds: string[] };

function priceGroup(price = "", storeIds: string[] = []): PriceGroup {
  return { id: crypto.randomUUID(), price, storeIds };
}

function todayAtStore(timeZone?: string | null) {
  try {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: timeZone ?? "Europe/Kyiv" }).format();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Kyiv" }).format();
  }
}

export function StockEventPriceDialog({ batch, onClose }: { batch: ProductStockDto; onClose: () => void }) {
  const t = useTranslations("Dashboard.shelf.stockTable.eventPrice");
  const locale = useLocale();
  const [eventId, setEventId] = useState("");
  const [groups, setGroups] = useState<PriceGroup[]>([]);
  const change = useSetStockEventPrice();
  const { data: stores = [], isLoading: storesLoading, isError: storesError } = useStores();
  const today = todayAtStore(batch.storeTimeZone);
  const query = useEvents(today, undefined, [batch.storeId]);
  const events = (query.data ?? []).filter((event) => !event.isRecurring && event.endsAt >= today);
  const event = events.find((entry) => entry.id === eventId);
  const regularPrice = batch.storeRetailPrice;
  const existing = event?.coefficients.find((row) => row.scopeType === "product" && row.scopeId === batch.productId);
  const assigned = groups.flatMap((group) => group.storeIds);
  const valid = groups.every((group) => {
    const price = parseEventPromoPrice(group.price);
    return group.storeIds.length > 0 && price != null && Number.isFinite(price);
  }) && new Set(assigned).size === assigned.length;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "UAH", currencyDisplay: "narrowSymbol" });
  const fieldClass = "w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground";
  const canSave = !!event && valid && !change.isPending && !query.isError && !storesError &&
    (groups.length > 0 || existing?.promoPrice != null || !!existing?.storePrices?.length);

  function eligibleStoreIds(selected?: DemandEvent) {
    if (!selected) return [];
    if (selected.scope === "network") return stores.map((store) => store.id);
    return selected.scope === "stores" ? selected.storeIds : selected.storeId ? [selected.storeId] : [];
  }

  const eligible = eligibleStoreIds(event);
  const allOptions = stores.filter((store) => eligible.includes(store.id));

  function selectEvent(id: string) {
    setEventId(id);
    change.reset();
    const selected = events.find((entry) => entry.id === id);
    const product = selected?.coefficients.find((row) => row.scopeType === "product" && row.scopeId === batch.productId);
    if (product?.storePrices?.length) {
      setGroups(product.storePrices.map((group) => priceGroup(String(group.price), group.storeIds)));
    } else if (product?.promoPrice != null) {
      setGroups([priceGroup(String(product.promoPrice), eligibleStoreIds(selected))]);
    } else {
      setGroups(selected ? [priceGroup("", [batch.storeId])] : []);
    }
  }

  function updateGroup(id: string, patch: Partial<Pick<PriceGroup, "price" | "storeIds">>) {
    setGroups((rows) => rows.map((row) => row.id === id ? { ...row, ...patch } : row));
    change.reset();
  }

  return (
    <Modal title={t("title")} onClose={() => { if (!change.isPending) onClose(); }}>
      <form className="grid gap-3" onSubmit={(e) => {
        e.preventDefault();
        if (!event || !canSave) return;
        const storePrices = groups.map((group) => ({ price: parseEventPromoPrice(group.price)!, storeIds: group.storeIds }));
        change.mutate({ eventId: event.id, stockId: batch.id, storePrices }, {
          onSuccess: () => {
            toast.success(t("saved"));
            onClose();
          },
        });
      }}>
        <div>
          <p className="text-sm font-semibold">{batch.productName}</p>
          <p className="text-sm text-muted-foreground">{batch.storeName}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {regularPrice == null ? t("unavailable") : t("retail", { price: money.format(regularPrice) })}
          </p>
        </div>
        {(query.isLoading || storesLoading) && <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>}
        {(query.isError || storesError) && <p role="alert" className="text-sm text-red-400">{t("loadError")}</p>}
        {!query.isLoading && !query.isError && events.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        )}
        {events.length > 0 && (
          <label className="grid gap-1 text-sm text-muted-foreground">
            {t("event")}
            <select className={fieldClass} value={eventId} disabled={change.isPending || storesLoading || storesError} onChange={(e) => selectEvent(e.target.value)}>
              <option value="">{t("choose")}</option>
              {events.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · {date.formatRange(new Date(entry.startsAt), new Date(entry.endsAt))}
                </option>
              ))}
            </select>
          </label>
        )}
        {event && (
          <>
            <p className="text-sm text-muted-foreground">{t("groupHelp")}</p>
            {groups.map((group, index) => {
              const options = allOptions.filter((store) => group.storeIds.includes(store.id) || !assigned.includes(store.id));
              const invalid = Number.isNaN(parseEventPromoPrice(group.price));
              return (
                <fieldset key={group.id} disabled={change.isPending} className="grid min-w-0 gap-2 rounded-md border border-border p-3">
                  <legend className="px-1 text-xs text-muted-foreground">{t("group", { number: index + 1 })}</legend>
                  <label className="grid gap-1 text-sm text-muted-foreground">
                    {t("price")}
                    <input className={fieldClass} inputMode="decimal" value={group.price} aria-invalid={invalid}
                      onChange={(e) => updateGroup(group.id, { price: e.target.value })} />
                    {invalid && <span className="text-red-400">{t("formatError")}</span>}
                  </label>
                  <LocationsMultiSelectDropdown
                    locations={options}
                    selectedIds={group.storeIds}
                    summaryLabel={t("selectedStores", { count: group.storeIds.length })}
                    placeholderLabel={t("chooseStores")}
                    doneLabel={t("done")}
                    disabled={change.isPending}
                    onToggle={(id) => updateGroup(group.id, {
                      storeIds: group.storeIds.includes(id) ? group.storeIds.filter((storeId) => storeId !== id) : [...group.storeIds, id],
                    })}
                  />
                  <Btn size="sm" variant="ghost" onClick={() => {
                    setGroups((rows) => rows.filter((row) => row.id !== group.id));
                    change.reset();
                  }}>{t("removeGroup")}</Btn>
                </fieldset>
              );
            })}
            <Btn variant="ghost" disabled={change.isPending || groups.length >= allOptions.length}
              onClick={() => setGroups((rows) => [...rows, priceGroup()])}>{t("addGroup")}</Btn>
          </>
        )}
        {change.error && <p role="alert" className="text-sm text-red-400">{change.error.message}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <Btn variant="ghost" disabled={change.isPending} onClick={onClose}>{t("cancel")}</Btn>
          <Btn type="submit" disabled={!canSave}>
            {change.isPending ? t("saving") : t("save")}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
