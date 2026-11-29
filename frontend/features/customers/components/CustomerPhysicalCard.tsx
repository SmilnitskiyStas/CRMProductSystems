"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Btn } from "@/components/ui/Btn";
import { useModules } from "@/features/modules/hooks/useModules";
import { ApiError } from "@/lib/api";
import { customersApi } from "../api/customers";

export function CustomerPhysicalCard({ customerId }: { customerId: string }) {
  const { data: modules } = useModules();
  return modules?.modules.includes("loyalty") ? <PhysicalCardForm key={customerId} customerId={customerId} /> : null;
}

function PhysicalCardForm({ customerId }: { customerId: string }) {
  const t = useTranslations("Dashboard.customers.physicalCard");
  const queryClient = useQueryClient();
  const queryKey = ["customers", customerId, "physical-card"];
  const card = useQuery({ queryKey, queryFn: () => customersApi.getPhysicalCard(customerId), retry: false });
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const update = useMutation({
    mutationFn: (code: string | null) => customersApi.setPhysicalCard(customerId, code),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      setDraft(null);
      setSaved(true);
    },
  });
  const code = (draft ?? card.data?.code ?? "").trim();
  const valid = /^[a-z0-9_-]{4,64}$/i.test(code);
  const conflict = update.error instanceof ApiError && update.error.status === 409;

  return (
    <section className="mb-4 space-y-3 rounded-lg border border-border p-4">
      <h3 className="font-semibold">{t("title")}</h3>
      {card.isError && <p role="alert">{t("loadError")}</p>}
      {card.isPending && <p role="status">{t("loading")}</p>}
      {card.data && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (valid && !update.isPending) {
            setSaved(false);
            update.mutate(code);
          }
        }}>
          <label className="flex flex-col gap-1 text-sm">
            {t("code")}
            <input
              autoComplete="off"
              maxLength={64}
              minLength={4}
              title={t("format")}
              className="rounded border border-border bg-background px-2 py-1.5"
              value={draft ?? card.data.code ?? ""}
              disabled={update.isPending}
              onChange={(event) => { setDraft(event.target.value); setSaved(false); update.reset(); }}
            />
          </label>
          <Btn type="submit" size="sm" disabled={!valid || update.isPending || code === card.data.code}>
            {t("save")}
          </Btn>
          {card.data.code && <Btn type="button" size="sm" disabled={update.isPending}
            onClick={() => { setSaved(false); update.mutate(null); }}>{t("unlink")}</Btn>}
        </form>
      )}
      {update.isError && <p role="alert">{t(conflict ? "duplicate" : "saveError")}</p>}
      {saved && <p role="status">{t("saved")}</p>}
    </section>
  );
}
