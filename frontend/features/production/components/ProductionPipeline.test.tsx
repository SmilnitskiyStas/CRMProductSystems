import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import { ProductionPipeline } from "./ProductionPipeline";

const state = vi.hoisted(() => ({ role: "enterprise_admin", dnd: {} as Record<string, (event: unknown) => void> }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useMe: () => ({ data: { role: state.role } }) }));
vi.mock("../hooks/useProductionInsights", () => ({ useProductionPipeline: () => ({ data: {
  newRequests: { count: 1, requests: [{ id: "new-request", storeName: "Store", totalQty: 3 }] },
}, isLoading: false, isError: false }) }));
vi.mock("./ProductionRequestDetail", () => ({ ProductionRequestDetail: () => null }));
vi.mock("./PipelineMoveDialog", () => ({ PipelineMoveDialog: ({ id, target }: { id: string; target: string }) => <div data-move={`${id}:${target}`}/> }));
vi.mock("@dnd-kit/core", () => ({
  DndContext: ({ children, ...props }: { children: ReactNode }) => { state.dnd = props as typeof state.dnd; return <>{children}</>; },
  PointerSensor: class {}, useSensor: vi.fn(), useSensors: vi.fn(),
  useDraggable: () => ({ attributes: {}, listeners: {}, setNodeRef: vi.fn() }),
  useDroppable: () => ({ setNodeRef: vi.fn(), isOver: false }),
}));
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  state.role = "enterprise_admin"; container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
function render() { act(() => root.render(<NextIntlClientProvider locale="en" messages={en}><ProductionPipeline /></NextIntlClientProvider>)); }
function drop(target: string) { act(() => state.dnd.onDragEnd({ active: { id: "new-request", data: { current: { column: "new" } } }, over: { id: target } })); }
it("opens the persisted workflow confirmation when dropped on the next stage", () => {
  render(); drop("work"); expect(container.querySelector('[data-move="new-request:work"]')).not.toBeNull();
});
it("does not allow skipping stages", () => { render(); drop("shipped"); expect(container.querySelector('[data-move]')).toBeNull(); });
it("offers the same workflow through a keyboard-accessible move button", () => {
  render(); const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${en.Dashboard.production.overview.moveNext}"]`)!;
  act(() => button.click()); expect(container.querySelector('[data-move="new-request:work"]')).not.toBeNull();
});
it("does not expose or execute moves for a user without production permission", () => {
  state.role = "cashier"; render(); drop("work");
  expect(container.querySelector('[data-move]')).toBeNull();
  expect(container.querySelector('button[aria-label="Move to next stage"]')).toBeNull();
});
