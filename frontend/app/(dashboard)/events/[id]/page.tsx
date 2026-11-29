"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Btn } from "@/components/ui/Btn";
import { useMe } from "@/features/auth/hooks/useAuth";
import {
  EventDetailPanel, getLinkedProductRules, isValidEventCoefficient, type EventProductDraft,
} from "@/features/events/components/EventDetailPanel";
import { EventForm } from "@/features/events/components/EventForm";
import { useCreateEvent, useDeleteEvent, useEvent, useUpdateEvent } from "@/features/events/hooks/useEvents";
import type { DemandEvent, UpsertEventPayload } from "@/features/events/types";
import { parseEventPromoPrice } from "@/features/events/utils";
import { useStores } from "@/features/stores/hooks/useStores";
import { AT_LEAST_STORE_MANAGER, hasRole } from "@/lib/roles";
import { useRequireTab } from "@/lib/useRequireTab";

export default function EventPage({ params }: { params: { id: string } }) {
  return <Suspense><EventPageContent id={params.id} /></Suspense>;
}

function EventPageContent({ id }: { id: string }) {
  const t = useTranslations("Dashboard.events.page");
  const date = useSearchParams().get("date");
  const dateParam = date && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) ? date : "";
  const calendarHref = dateParam ? `/events?date=${dateParam}` : "/events";
  const creating = id === "new";
  const { data: me } = useMe();
  const allowed = useRequireTab("/events", "calendar", hasRole(me?.role, AT_LEAST_STORE_MANAGER));
  const event = useEvent(id, allowed && !creating);

  if (!allowed) return null;

  return (
    <div className="grid gap-4 px-4 py-6 sm:px-8">
      <Link href={calendarHref} className="flex w-fit items-center gap-2 text-sm text-blue-400 hover:underline">
        <ArrowLeft size={15} aria-hidden /> {t("backToCalendar")}
      </Link>
      {!creating && event.isPending && <p className="text-sm text-muted-foreground">{t("loading")}</p>}
      {!creating && event.isError && <p role="alert" className="text-sm text-red-400">{event.error.message}</p>}
      {(creating || event.data) && (
        <EventEditor key={id} event={event.data ?? null} date={dateParam} calendarHref={calendarHref} />
      )}
    </div>
  );
}

function EventEditor({ event, date, calendarHref }: { event: DemandEvent | null; date: string; calendarHref: string }) {
  const router = useRouter();
  const t = useTranslations("Dashboard.events.page");
  const form = useTranslations("Dashboard.events.eventForm");
  const detail = useTranslations("Dashboard.events.dayDetail");
  const { data: stores = [] } = useStores();
  const create = useCreateEvent();
  const update = useUpdateEvent();
  const remove = useDeleteEvent();
  const [draft, setDraft] = useState<EventProductDraft[] | null>(null);
  const saved = getLinkedProductRules(event);
  const products = draft ?? Array.from(saved, ([productId, rule]) => ({
    productId,
    coefficient: String(rule.coefficient),
    promoPrice: rule.promoPrice == null ? "" : String(rule.promoPrice),
  }));
  const pending = create.isPending || update.isPending || remove.isPending;
  const invalid = products.some((product) =>
    !isValidEventCoefficient(product.coefficient) || Number.isNaN(parseEventPromoPrice(product.promoPrice)));

  function save(payload: UpsertEventPayload) {
    if (invalid || pending) return;
    if (payload.isRecurring && products.some((product) => parseEventPromoPrice(product.promoPrice) !== null)) {
      toast.error(detail("promoPriceOneTime"));
      return;
    }
    const changes: NonNullable<UpsertEventPayload["productChanges"]> = [];
    const current = new Set(products.map((product) => product.productId));
    for (const productId of saved.keys()) {
      if (!current.has(productId)) changes.push({ productId, coefficient: null });
    }
    for (const { productId, coefficient, promoPrice } of products) {
      const value = Number(coefficient);
      const price = parseEventPromoPrice(promoPrice);
      const previous = saved.get(productId);
      const priceChanged = price !== (previous?.promoPrice ?? null);
      if (previous?.coefficient !== value || priceChanged) {
        changes.push({
          productId,
          coefficient: value,
          ...(priceChanged && (price === null ? { clearPromoPrice: true } : { promoPrice: price })),
        });
      }
    }

    const request = { ...payload, productChanges: changes };
    const onError = (error: Error) => toast.error(error.message);
    if (event) {
      update.mutate({ id: event.id, payload: request }, {
        onError,
        onSuccess: () => {
          setDraft(null);
          toast.success(t("toastUpdated"));
        },
      });
    } else {
      create.mutate(request, {
        onError,
        onSuccess: (created) => {
          toast.success(t("toastCreated"));
          router.replace(`/events/${created.id}?date=${created.startsAt}`);
        },
      });
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 break-words text-xl font-bold">{event?.name ?? form("createTitle")}</h1>
        <div className="flex flex-wrap gap-2">
          {event && (
            <Btn variant="dangerOutline" disabled={pending} onClick={() => {
              if (!window.confirm(t("confirmDelete"))) return;
              remove.mutate(event.id, {
                onError: (error) => toast.error(error.message),
                onSuccess: () => {
                  toast.success(t("toastDeleted"));
                  router.push(calendarHref);
                },
              });
            }}>
              {form("deleteButton")}
            </Btn>
          )}
          <Btn type="submit" form="event-settings-form" disabled={pending || invalid}>
            {create.isPending || update.isPending ? form("savingButton") : form("saveButton")}
          </Btn>
        </div>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="event-settings">
          <h2 id="event-settings" className="mb-4 text-base font-semibold">{t("settingsTitle")}</h2>
          <EventForm
            event={event}
            initialDate={date || undefined}
            stores={stores}
            isPending={pending}
            onSubmit={save}
          />
        </section>
        <EventDetailPanel
          event={event}
          products={products}
          onProductsChange={setDraft}
          stores={stores}
          referenceDateIso={date}
          isPending={pending}
        />
      </div>
    </>
  );
}
