import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import { ProductionItemPicker } from "./ProductionItemPicker";

const state = vi.hoisted(() => ({ queries: vi.fn(), change: vi.fn(), submit: vi.fn() }));
vi.mock("../hooks/useProduction", () => ({ useProductionItems: (purpose: string, search: string, selectedId?: string) => {
  state.queries(purpose, search, selectedId);
  const items = purpose === "output" ? [{ id: "bread", name: "Own bread", unit: "kg" }] : [{ id: "flour", name: "Flour", unit: "kg" }];
  return { data: items.filter(item => (!selectedId || item.id === selectedId) && item.name.toLowerCase().includes(search.toLowerCase())), isFetching: false, isError: false };
} }));
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers(); vi.clearAllMocks();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); });
function Harness({ purpose }: { purpose: "output" | "ingredient" }) {
  const [value, setValue] = useState("");
  return <form onSubmit={event => { event.preventDefault(); state.submit(); }}>
    <ProductionItemPicker value={value} purpose={purpose} label="Item" placeholder="Search" onChange={item => {
      state.change(item); setValue(item?.id ?? "");
    }} />
  </form>;
}
function render(purpose: "output" | "ingredient") {
  act(() => root.render(<NextIntlClientProvider locale="en" messages={en}><Harness purpose={purpose}/></NextIntlClientProvider>));
  const input = container.querySelector("input")!; act(() => input.focus()); return input;
}
it.each(["output", "ingredient"] as const)("uses the %s eligibility filter and supports keyboard selection", purpose => {
  const input = render(purpose);
  expect(container.querySelectorAll('[role="option"]')).toHaveLength(1);
  expect(container.querySelector('[role="option"]')?.textContent).toContain(purpose === "output" ? "Own bread" : "Flour");
  act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(state.change).toHaveBeenCalledWith(expect.objectContaining({ id: purpose === "output" ? "bread" : "flour" }));
  expect(state.submit).not.toHaveBeenCalled();
  expect(input.value).toBe(purpose === "output" ? "Own bread" : "Flour");
});
it("debounces server search, blocks stale results and never submits the recipe on Enter", () => {
  const input = render("ingredient");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "missing");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(container.querySelector('[role="option"]')).toBeNull();
  act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(state.change).toHaveBeenCalledWith(null); expect(state.submit).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(250); });
  expect(state.queries).toHaveBeenCalledWith("ingredient", "missing", undefined);
  expect(container.textContent).toContain(en.Dashboard.production.itemPicker.empty);
});
