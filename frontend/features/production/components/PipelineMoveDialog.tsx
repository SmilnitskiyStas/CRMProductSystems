"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Modal } from "@/components/ui/Modal";
import { Btn } from "@/components/ui/Btn";
import { useProductionRequest } from "../hooks/useProductionRequests";
import { movePipelineRequest, PipelineMoveError, type MoveTarget } from "../lib/movePipelineRequest";
import { fmtQty, mutedText, useIntlLocale } from "./InsightsShared";

export function PipelineMoveDialog({ id, target, onClose }: { id: string; target: MoveTarget; onClose: () => void }) {
  const t = useTranslations("Dashboard.production.overview");
  const intl = useIntlLocale();
  const qc = useQueryClient();
  const { data: request, isLoading, isError } = useProductionRequest(id);
  const move = useMutation({
    mutationFn: () => movePipelineRequest(id, target),
    onSuccess: onClose,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["production"] });
      qc.invalidateQueries({ queryKey: ["stock"] });
    },
  });
  const orderCount = new Set(request?.lines.flatMap(line => (line.linkedOrders ?? []).map(order => order.orderId))).size;
  return <Modal title={t(`moveTitle_${target}`)} onClose={() => { if (!move.isPending) onClose(); }} width={560}>
    {isLoading ? <p style={mutedText}>{t("loading")}</p> : isError || !request ? <p role="alert">{t("loadError")}</p> : <>
      <p style={{ color: "hsl(var(--foreground))", fontSize: 14 }}>{request.storeLocationName}</p>
      <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
        {request.lines.map(line => <div key={line.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, ...mutedText }}>
          <span>{line.itemName}</span><span>{fmtQty(target === "work" ? line.requestedQty : line.acceptedQty, intl)} {line.unit}</span>
        </div>)}
      </div>
      <p style={mutedText}>{t(`moveDescription_${target}`, { count: orderCount })}</p>
      {move.isError && <p role="alert" style={{ color: "#F87171", fontSize: 13 }}>
        {move.error instanceof PipelineMoveError ? t(`moveError_${move.error.reason}`) : move.error.message}
        {target === "ready" && <><br />{t("movePartialHint")}</>}
      </p>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
        <Btn variant="ghost" onClick={onClose} disabled={move.isPending}>{t("moveCancel")}</Btn>
        <Btn onClick={() => move.mutate()} disabled={move.isPending}>{move.isPending ? t("movePending") : t("moveConfirm")}</Btn>
      </div>
    </>}
  </Modal>;
}
