import { beforeEach, expect, it, vi } from "vitest";
import { productionApi } from "../api/production-api";
import { movePipelineRequest, PipelineMoveError } from "./movePipelineRequest";
import type { ProductionRequestDetailDto } from "../types";

vi.mock("../api/production-api", () => ({ productionApi: {
  getRequest: vi.fn(), reviewRequest: vi.fn(), getOrder: vi.fn(), startOrder: vi.fn(), completeOrder: vi.fn(), shipRequest: vi.fn(),
} }));
const request = (overrides: Partial<ProductionRequestDetailDto> = {}) => ({
  id: "request", status: "accepted", productionStage: "planned", shippedAt: null,
  lines: [{ id: "line", itemId: "bread", requestedQty: 3, acceptedQty: 3, linkedOrders: [{ orderId: "order", status: "planned", qty: 3 }] }],
  ...overrides,
} as ProductionRequestDetailDto);
beforeEach(() => { vi.resetAllMocks(); });

it("accepts the requested quantities through the existing review endpoint", async () => {
  vi.mocked(productionApi.getRequest).mockResolvedValue(request({ status: "submitted" }));
  await movePipelineRequest("request", "work");
  expect(productionApi.reviewRequest).toHaveBeenCalledWith("request", { lines: [{ lineId: "line", acceptedQty: 3 }] });
  expect(productionApi.completeOrder).not.toHaveBeenCalled();
});
it("rejects a stale request without any write", async () => {
  vi.mocked(productionApi.getRequest).mockResolvedValue(request({ status: "cancelled" }));
  await expect(movePipelineRequest("request", "work")).rejects.toBeInstanceOf(PipelineMoveError);
  expect(productionApi.reviewRequest).not.toHaveBeenCalled();
});
it("cannot complete a request with unplanned quantities", async () => {
  const req = request(); req.lines[0].linkedOrders![0].qty = 2;
  vi.mocked(productionApi.getRequest).mockResolvedValue(req);
  await expect(movePipelineRequest("request", "ready")).rejects.toMatchObject({ reason: "unplanned" });
  expect(productionApi.startOrder).not.toHaveBeenCalled(); expect(productionApi.completeOrder).not.toHaveBeenCalled();
});
it("deduplicates shared orders, starts planned orders and completes them once", async () => {
  const req = request(); req.lines.push({ ...req.lines[0], id: "line-2" });
  vi.mocked(productionApi.getRequest).mockResolvedValue(req);
  vi.mocked(productionApi.getOrder).mockResolvedValue({ id: "order", status: "planned" } as Awaited<ReturnType<typeof productionApi.getOrder>>);
  await movePipelineRequest("request", "ready");
  expect(productionApi.startOrder).toHaveBeenCalledOnce(); expect(productionApi.completeOrder).toHaveBeenCalledOnce();
  expect(vi.mocked(productionApi.startOrder).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(productionApi.completeOrder).mock.invocationCallOrder[0]);
});
it("does not consume stock again when retrying a completed order", async () => {
  vi.mocked(productionApi.getRequest).mockResolvedValue(request());
  vi.mocked(productionApi.getOrder).mockResolvedValue({ id: "order", status: "done" } as Awaited<ReturnType<typeof productionApi.getOrder>>);
  await movePipelineRequest("request", "ready");
  expect(productionApi.startOrder).not.toHaveBeenCalled(); expect(productionApi.completeOrder).not.toHaveBeenCalled();
});
it("ships only from the server-confirmed ready stage", async () => {
  vi.mocked(productionApi.getRequest).mockResolvedValue(request());
  await expect(movePipelineRequest("request", "shipped")).rejects.toBeInstanceOf(PipelineMoveError);
  expect(productionApi.shipRequest).not.toHaveBeenCalled();
  vi.mocked(productionApi.getRequest).mockResolvedValue(request({ productionStage: "ready" }));
  await movePipelineRequest("request", "shipped");
  expect(productionApi.shipRequest).toHaveBeenCalledWith("request");
});
it("propagates a stock failure and does not continue completing other orders", async () => {
  const req = request(); req.lines.push({ ...req.lines[0], id: "line-2", linkedOrders: [{ orderId: "second", status: "in_progress", qty: 3 }] });
  vi.mocked(productionApi.getRequest).mockResolvedValue(req);
  vi.mocked(productionApi.getOrder).mockImplementation(async id => ({ id, status: "in_progress" } as Awaited<ReturnType<typeof productionApi.getOrder>>));
  vi.mocked(productionApi.completeOrder).mockRejectedValue(new Error("Insufficient stock"));
  await expect(movePipelineRequest("request", "ready")).rejects.toThrow("Insufficient stock");
  expect(productionApi.completeOrder).toHaveBeenCalledOnce(); expect(productionApi.shipRequest).not.toHaveBeenCalled();
});
