"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { useController, useForm } from "react-hook-form";
import { z } from "zod";
import { Btn } from "@/components/ui/Btn";
import { inputStyle } from "@/components/ui/fieldStyles";
import type { CompetitorPreferenceSelection, CompetitorPreferences } from "../types";

const CITY_MAX_LENGTH = 120;
const schema = z.object({
  city: z.string().trim().max(CITY_MAX_LENGTH),
  retailerIds: z.array(z.string()),
});

type Props = {
  locationId: string | null;
  preferences: CompetitorPreferences;
  saveError: boolean;
  onCancel: () => void;
  onSave: (selection: CompetitorPreferenceSelection) => Promise<void>;
};

export function CompetitorPreferencesForm({ locationId, preferences, saveError, onCancel, onSave }: Props) {
  const t = useTranslations("Dashboard.competitorPrices");
  const cityHelpId = useId();
  const cityErrorId = useId();
  const { control, register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { city: preferences.city ?? "", retailerIds: preferences.retailerIds },
  });
  const { field: retailers } = useController({ name: "retailerIds", control });
  const submitting = formState.isSubmitting;

  return (
    <form
      className="space-y-4 border-t border-border pt-4"
      onSubmit={handleSubmit(({ city, retailerIds }) => onSave({ locationId, city: city || null, retailerIds }))}
    >
      <div className="max-w-md space-y-1">
        <label className="grid gap-1 text-sm">
          {t("preferencesCity")}
          <input
            {...register("city")}
            style={inputStyle}
            className="focus-visible:ring-2 focus-visible:ring-ring"
            maxLength={CITY_MAX_LENGTH}
            placeholder={t("preferencesCityPlaceholder")}
            aria-invalid={!!formState.errors.city}
            aria-describedby={formState.errors.city ? `${cityHelpId} ${cityErrorId}` : cityHelpId}
            disabled={submitting}
          />
        </label>
        <p id={cityHelpId} className="text-xs text-muted-foreground">{t("preferencesCityHelp")}</p>
        {formState.errors.city && (
          <p id={cityErrorId} role="alert" className="text-sm text-red-300">
            {t("preferencesCityTooLong", { max: CITY_MAX_LENGTH })}
          </p>
        )}
      </div>
      <fieldset disabled={submitting}>
        <legend className="mb-2 text-sm font-medium">{t("preferencesNetworks")}</legend>
        <div className="flex flex-wrap gap-2">
          {preferences.retailers.map((retailer) => (
            <label
              key={retailer.id}
              className="flex min-h-9 items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm has-[:checked]:border-primary/60 has-[:checked]:bg-primary/10"
            >
              <input
                name={retailers.name}
                type="checkbox"
                checked={retailers.value.includes(retailer.id)}
                className="h-4 w-4 accent-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onBlur={retailers.onBlur}
                onChange={(event) => retailers.onChange(event.target.checked
                  ? [...retailers.value, retailer.id]
                  : retailers.value.filter((id) => id !== retailer.id))}
              />
              {retailer.name}
            </label>
          ))}
        </div>
      </fieldset>
      {saveError && <p role="alert" className="text-sm text-red-300">{t("preferencesSaveError")}</p>}
      <div className="flex flex-wrap gap-2">
        <Btn type="submit" disabled={submitting}>{t(submitting ? "preferencesSaving" : "preferencesSave")}</Btn>
        <Btn variant="ghost" disabled={submitting} onClick={onCancel}>{t("preferencesCancel")}</Btn>
      </div>
    </form>
  );
}
