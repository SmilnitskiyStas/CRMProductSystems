// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import { ZoneDialog } from "./ZoneDialog";

const mutate = vi.hoisted(() => vi.fn());
vi.mock("../hooks/useFloorPlan", () => ({ useCreateZone: () => ({ mutate, isPending: false, isError: false }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  mutate.mockReset(); host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  await act(async () => root.render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><ZoneDialog locationId="shop" initialType="freezer" onClose={vi.fn()} onCreated={vi.fn()} /></NextIntlClientProvider>));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
function field(label: string) {
  const el = Array.from(host.querySelectorAll("label")).find((l) => l.textContent?.trim() === label)!;
  return (el.querySelector("input") ?? host.querySelector(`#${el.htmlFor}`)) as HTMLInputElement;
}
async function type(label: string, value: string) {
  await act(async () => {
    const input = field(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
it("previews six baskets and submits dimensions for generated product sections", async () => {
  expect(host.querySelector<HTMLSelectElement>("select")!.value).toBe("freezer");
  expect(host.textContent).toContain("Baskets: 6");
  expect(host.textContent).toContain("Product sections: 6");
  await type("Name", "Freezer");
  await type("Columns within each basket", "2");
  expect(host.textContent).toContain("Product sections: 12");
  expect(host.textContent).toContain("22.75 × 14 cm");
  await act(async () => submit().click());
  expect(mutate.mock.calls[0][0]).toMatchObject({ type: "freezer", shelvesCount: 12, equipment: { widthCm: 100, depthCm: 50, rows: 3, columns: 2, compartmentColumns: 2 } });
});
it("prevents baskets that do not fit, then allows automatic fitting", async () => {
  await type("Name", "Freezer");
  await type("Basket width, cm", "50");
  expect(submit().disabled).toBe(true);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("do not fit");
  await type("Basket width, cm", "");
  expect(submit().disabled).toBe(false);
});
it("keeps the free layout option available for existing workflows", async () => {
  await type("Name", "Free layout");
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await act(async () => submit().click());
  expect(mutate.mock.calls[0][0].equipment).toBeUndefined();
  expect(mutate.mock.calls[0][0].shelvesCount).toBe(1);
});
