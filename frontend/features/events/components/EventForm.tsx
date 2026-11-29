"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import type { StoreDto as Store } from "@/features/stores/types";
import { LocationsMultiSelectDropdown } from "@/features/users/components/LocationsMultiSelectDropdown";
import { EVENT_TYPES, getEventTypeLabel, type DemandEvent, type EventType, type UpsertEventPayload } from "../types";
import { useMemo } from "react";

// Zod .min(1, message) messages need translated text, so the schema is built once per
// render inside the component (see `useMemo(() => buildSchema(t), [t])` below) — mirrors
// `buildSchema(t)` in features/legal-entities/components/LegalEntityFormDialog.tsx (i18n
// Block 8b), which itself mirrors features/locations/components/LocationFormDialog.tsx
// (i18n Block 2).
function buildSchema(t: ReturnType<typeof useTranslations>) {
  return z
    .object({
      name: z.string().min(1, t("validationRequired")).max(255),
      eventType: z.enum(["holiday", "promo", "local_event", "season_start", "custom"]),
      scope: z.enum(["network", "store", "stores"]),
      storeId: z.string().optional(),
      storeIds: z.array(z.string()).optional(),
      startsAt: z.string().min(1, t("validationDateRequired")),
      endsAt: z.string().min(1, t("validationDateRequired")),
      isRecurring: z.boolean(),
      notes: z.string().optional(),
    })
    .refine((v) => v.scope !== "store" || !!v.storeId, {
      message: t("validationStoresRequired"),
      path: ["storeId"],
    })
    .refine((v) => v.endsAt >= v.startsAt, {
      message: t("validationDateOrder"),
      path: ["endsAt"],
    })
    .refine((v) => v.scope !== "stores" || (v.storeIds && v.storeIds.length > 0), {
      message: t("validationStoresRequired"),
      path: ["storeIds"],
    });
}

type FormValues = z.infer<ReturnType<typeof buildSchema>>;

interface Props {
  event: DemandEvent | null; // null = create
  initialDate?: string;
  stores: Store[];
  isPending: boolean;
  onSubmit: (payload: UpsertEventPayload) => void;
}

const inputStyle: React.CSSProperties = {
  width: "100%", background: "#111827", border: "1px solid #1F2937",
  borderRadius: 8, color: "#E8EDF5", fontSize: 13, padding: "8px 12px",
  outline: "none", boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = {
  display: "block", color: "#9CA3AF", fontSize: 12, fontWeight: 500, marginBottom: 5,
};

const errStyle: React.CSSProperties = { color: "#F87171", fontSize: 11, marginTop: 3 };

export function EventForm({ event, initialDate, stores, isPending, onSubmit }: Props) {
  const t = useTranslations("Dashboard.events.eventForm");
  const tTypes = useTranslations("Dashboard.events.types");

  const schema = useMemo(() => buildSchema(t), [t]);

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: event
      ? {
          name: event.name, eventType: event.eventType, scope: event.scope,
          storeId: event.storeId ?? "", storeIds: event.storeIds ?? [],
          startsAt: event.startsAt, endsAt: event.endsAt,
          isRecurring: event.isRecurring, notes: event.notes ?? "",
        }
      : {
          name: "", eventType: "custom", scope: "network", storeId: "", storeIds: [],
          startsAt: initialDate ?? new Date().toISOString().slice(0, 10),
          endsAt: initialDate ?? new Date().toISOString().slice(0, 10),
          isRecurring: false, notes: "",
        },
  });

  const scope = watch("scope");
  const storeId = watch("storeId") ?? "";
  const storeIds = watch("storeIds") ?? [];

  function toggleStoreId(id: string) {
    const next = storeIds.includes(id) ? storeIds.filter((x) => x !== id) : [...storeIds, id];
    setValue("storeIds", next, { shouldValidate: true });
  }

  function submit(v: FormValues) {
    onSubmit({
      name: v.name,
      eventType: v.eventType as EventType,
      scope: v.scope,
      storeId: v.scope === "store" ? v.storeId || null : null,
      storeIds: v.scope === "stores" ? v.storeIds ?? [] : [],
      startsAt: v.startsAt,
      endsAt: v.endsAt,
      isRecurring: v.isRecurring,
      notes: v.notes || null,
    });
  }

  return (
    <form id="event-settings-form" onSubmit={handleSubmit(submit)}>
      <fieldset disabled={isPending} className="grid min-w-0 gap-3.5">
        <div>
          <label htmlFor="event-name" style={labelStyle}>{t("nameLabel")}</label>
          <input id="event-name" {...register("name")} style={inputStyle} placeholder={t("namePlaceholder")} />
          {errors.name && <div style={errStyle}>{errors.name.message}</div>}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label htmlFor="event-eventType" style={labelStyle}>{t("typeLabel")}</label>
            <select id="event-eventType" {...register("eventType")} style={inputStyle}>
              {EVENT_TYPES.map((value) => (
                <option key={value} value={value}>{getEventTypeLabel(tTypes, value)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="event-scope" style={labelStyle}>{t("scopeLabel")}</label>
            <select id="event-scope" {...register("scope")} style={inputStyle}>
              <option value="network">{t("scopeNetworkOption")}</option>
              <option value="store">{t("scopeStoreOption")}</option>
              <option value="stores">{t("scopeStoresOption")}</option>
            </select>
          </div>
        </div>

        {scope === "store" && (
          <div>
            <label htmlFor="event-storeId" style={labelStyle}>{t("storeLabel")}</label>
            <select id="event-storeId" {...register("storeId")} value={storeId} style={inputStyle}>
              <option value="">{t("storePlaceholder")}</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {errors.storeId && <div style={errStyle}>{errors.storeId.message}</div>}
          </div>
        )}

        {scope === "stores" && (
          <div>
            <label style={labelStyle}>{t("storesLabel")}</label>
            <LocationsMultiSelectDropdown
              locations={stores}
              selectedIds={storeIds}
              onToggle={toggleStoreId}
              summaryLabel={t("storesSelectedCount", { count: storeIds.length })}
              placeholderLabel={t("storesPlaceholder")}
              doneLabel={t("storesDoneButton")}
            />
            {errors.storeIds && <div style={errStyle}>{errors.storeIds.message}</div>}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label htmlFor="event-startsAt" style={labelStyle}>{t("startsAtLabel")}</label>
            <input type="date" id="event-startsAt" {...register("startsAt")} style={inputStyle} />
            {errors.startsAt && <div style={errStyle}>{errors.startsAt.message}</div>}
          </div>
          <div>
            <label htmlFor="event-endsAt" style={labelStyle}>{t("endsAtLabel")}</label>
            <input type="date" id="event-endsAt" {...register("endsAt")} style={inputStyle} />
            {errors.endsAt && <div style={errStyle}>{errors.endsAt.message}</div>}
          </div>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#9CA3AF", fontSize: 13 }}>
          <input type="checkbox" {...register("isRecurring")} />
          {t("recurringLabel")}
        </label>

        <div>
          <label htmlFor="event-notes" style={labelStyle}>{t("notesLabel")}</label>
          <input id="event-notes" {...register("notes")} style={inputStyle} placeholder={t("notesPlaceholder")} />
        </div>

      </fieldset>
    </form>
  );
}
