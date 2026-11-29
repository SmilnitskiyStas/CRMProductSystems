"use client";

import { Settings2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { useCompetitorPreferences, useUpdateCompetitorPreferences } from "../hooks/useCompetitorPreferences";
import type { CompetitorPreferenceSelection } from "../types";
import { CompetitorPreferencesForm } from "./CompetitorPreferencesForm";

export function CompetitorPreferencesPanel({ locationId }: { locationId: string | null }) {
  const t = useTranslations("Dashboard.competitorPrices");
  const editorId = useId();
  const editorTrigger = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const preferences = useCompetitorPreferences(locationId);
  const update = useUpdateCompetitorPreferences();
  const current = preferences.data;
  const selectedRetailers = current?.retailers.filter((retailer) => current.retailerIds.includes(retailer.id)) ?? [];

  function closeEditor(wasSaved: boolean) {
    setEditing(false);
    setSaved(wasSaved);
    editorTrigger.current?.focus();
  }

  async function savePreferences(selection: CompetitorPreferenceSelection) {
    try {
      await update.mutateAsync(selection);
      closeEditor(true);
    } catch {
      // The mutation exposes the error while the editor keeps the draft available.
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-3">
        {current && (
          <div className="min-w-0 space-y-1 text-sm">
            <div className="text-muted-foreground">
              {t("preferencesNetworks")}{locationId === null && ` · ${t("preferencesBusiness")}`}
            </div>
            <div className="break-words font-medium">
              {current.hasPreferences
                ? selectedRetailers.map((retailer) => retailer.name).join(", ") || t("preferencesNoNetworks")
                : t("preferencesAllNetworks")}
            </div>
          </div>
        )}
        {current?.city && (
          <div className="space-y-1 text-sm">
            <div className="text-muted-foreground">{t("preferencesCity")}</div>
            <div className="font-medium">{current.city}</div>
          </div>
        )}
        {current?.canEdit && (
          <button
            type="button"
            ref={editorTrigger}
            aria-expanded={editing}
            aria-controls={editorId}
            aria-disabled={update.isPending}
            className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring aria-disabled:opacity-50 sm:ml-auto"
            onClick={() => {
              if (update.isPending) return;
              if (editing) {
                closeEditor(false);
                return;
              }
              update.reset();
              setSaved(false);
              setEditing(true);
            }}
          >
            <Settings2 size={16} aria-hidden="true" />
            {t("preferencesTitle")}
          </button>
        )}
      </div>
      {preferences.isPending && <p role="status" className="text-sm text-muted-foreground">{t("preferencesLoading")}</p>}
      {preferences.isError && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-300">{t("preferencesLoadError")}</p>
          <Btn size="sm" variant="ghost" disabled={preferences.isFetching} onClick={() => void preferences.refetch()}>{t("retry")}</Btn>
        </div>
      )}
      {current?.inherited && <p className="text-sm text-muted-foreground">{t("preferencesInherited")}</p>}
      <div id={editorId} hidden={!editing || !current?.canEdit}>
        {editing && current?.canEdit && (
          <CompetitorPreferencesForm
            locationId={locationId}
            preferences={current}
            saveError={update.isError}
            onCancel={() => closeEditor(false)}
            onSave={savePreferences}
          />
        )}
      </div>
      {saved && <p role="status" className="text-sm text-emerald-300">{t("preferencesSaved")}</p>}
    </section>
  );
}
