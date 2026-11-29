import { productionApi } from "../api/production-api";

export type PipelineColumn = "new" | "work" | "ready" | "shipped";
export type MoveTarget = Exclude<PipelineColumn, "new">;

export const nextPipelineColumn: Record<PipelineColumn, MoveTarget | null> = {
  new: "work", work: "ready", ready: "shipped", shipped: null,
};

export class PipelineMoveError extends Error {
  constructor(public readonly reason: "changed" | "unplanned") { super(reason); }
}

/** Use the real workflow endpoints: no client-only status changes or skipped stages. */
export async function movePipelineRequest(id: string, target: MoveTarget) {
  const request = await productionApi.getRequest(id);
  if (target === "work") {
    if (request.status !== "submitted") throw new PipelineMoveError("changed");
    return productionApi.reviewRequest(id, {
      lines: request.lines.map(line => ({ lineId: line.id, acceptedQty: line.requestedQty })),
    });
  }
  if (target === "shipped") {
    if (request.productionStage !== "ready") throw new PipelineMoveError("changed");
    return productionApi.shipRequest(id);
  }
  if (!["accepted", "partial"].includes(request.status) || request.shippedAt)
    throw new PipelineMoveError("changed");
  const lines = request.lines.filter(line => (line.acceptedQty ?? 0) > 0);
  if (!lines.length || lines.some(line => (line.linkedOrders ?? []).filter(order => order.status !== "cancelled")
    .reduce((sum, order) => sum + order.qty, 0) + 1e-8 < (line.acceptedQty ?? 0)))
    throw new PipelineMoveError("unplanned");
  const ids = [...new Set(lines.flatMap(line => (line.linkedOrders ?? [])
    .filter(order => order.status !== "cancelled").map(order => order.orderId)))];
  const orders = await Promise.all(ids.map(orderId => productionApi.getOrder(orderId)));
  if (orders.some(order => !["planned", "in_progress", "done"].includes(order.status)))
    throw new PipelineMoveError("changed");
  // Each completion is atomic on the server. A retry skips orders already completed.
  for (const order of orders) {
    if (order.status === "done") continue;
    if (order.status === "planned") await productionApi.startOrder(order.id);
    await productionApi.completeOrder(order.id);
  }
  return productionApi.getRequest(id);
}
