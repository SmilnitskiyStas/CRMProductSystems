// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProviderPage from "@/app/(dashboard)/provider/page";
import en from "@/messages/en.json";
import type { TenantSummaryDto } from "../types";

const fixtures = vi.hoisted(() => ({ tenants: [] as TenantSummaryDto[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useMe: () => ({ data: { role: "provider" } }), ME_KEY: ["me"] }));
vi.mock("../hooks/useProvider", () => {
  const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn() });
  return {
    useTenants: () => ({ data: fixtures.tenants, refetch: vi.fn() }),
    useProviderHealth: () => ({ data: null }),
    useTenant: (id: string) => ({ data: { ...fixtures.tenants.find((t) => t.id === id), lastActivityAt: null } }),
    useTenantUsers: () => ({ data: [] }),
    useTenantAiAgents: () => ({ data: [] }),
    useUpdatePlan: mutation, useUpdateModules: mutation, useImpersonate: mutation,
    useActivateTenant: mutation, useDeactivateTenant: mutation, useUpdateAiAgent: mutation,
  };
});
// These independent screens are not opened in the list/drawer checks below.
vi.mock("./CreateTenantWizard", () => ({ CreateTenantWizard: () => null }));
vi.mock("./ProviderLogsPanel", () => ({ ProviderLogsPanel: () => null }));
vi.mock("./BeautySection", () => ({ BeautySection: () => null }));
vi.mock("./AddTenantUserModal", () => ({ AddTenantUserModal: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

function button(text: string, scope: ParentNode = container) {
  const result = Array.from(scope.querySelectorAll<HTMLElement>('button, [role="button"]')).find((b) => b.textContent?.includes(text));
  if (!result) throw new Error(`Missing button: ${text}`);
  return result;
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}
async function search(value: string) {
  await act(async () => {
    const input = container.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  fixtures.tenants = [
    { id: "retail", name: "Market", slug: "market", businessType: "retail" },
    { id: "beauty-1", name: "Beauty studio", slug: "salon-center", businessType: "beauty" },
    { id: "beauty-2", name: "Hair studio", slug: "hair-studio", businessType: "beauty" },
    { id: "supplier", name: "Supplier store", slug: "supplier", businessType: "supplier" },
  ].map((tenant) => ({ ...tenant, plan: "basic", modules: [], isActive: true, createdAt: "2026-11-19T00:00:00Z", userCount: 1, storeCount: 1, expiredBatchCount: 0 }) as TenantSummaryDto);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><ProviderPage /></NextIntlClientProvider>
    </QueryClientProvider>,
  ));
});
afterEach(async () => {
  await act(async () => root.unmount());
  queryClient.clear();
  container.remove();
});

describe("Provider company list", () => {
  it("filters Beauty businesses, combines the type with search, and can show all types again", async () => {
    const filters = container.querySelector('[role="group"]')!;
    expect(button("Beauty", filters).textContent).toContain("2");
    await click(button("Beauty", filters));
    expect(button("Beauty", filters).getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Beauty studio");
    expect(container.textContent).toContain("Hair studio");
    expect(container.textContent).not.toContain("Market");
    expect(container.textContent).not.toContain("Supplier store");
    await search("SALON-CENTER");
    expect(container.textContent).toContain("Beauty studio");
    expect(container.textContent).not.toContain("Hair studio");
    await search("market");
    expect(container.textContent).toContain("Nothing found");
    await click(button("All types", filters));
    expect(container.textContent).toContain("Market");
  });

  it("keeps the supplier list separate and remembers the selected client type", async () => {
    await click(button("Beauty", container.querySelector('[role="group"]')!));
    await click(button("Suppliers (1)"));
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(container.textContent).toContain("Supplier store");
    expect(container.textContent).not.toContain("Beauty studio");
    await click(button("Clients (3)"));
    expect(container.textContent).toContain("Beauty studio");
    expect(container.textContent).not.toContain("Market");
  });

  it("opens the real details drawer above the list and closes by Escape, close button, or backdrop", async () => {
    await click(button("Market"));
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-label")).toBe("Client details");
    expect(dialog.style.position).toBe("fixed");
    expect(dialog.style.right).toBe("0px");
    expect((dialog.previousElementSibling as HTMLElement).style.backdropFilter).toBe("blur(2px)");
    expect(container.querySelector('[role="group"]')).not.toBeNull();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await click(button("Market"));
    await click(container.querySelector<HTMLElement>('[aria-label="Close client details"]')!);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await click(button("Market"));
    await click(container.querySelector('[role="dialog"]')!.previousElementSibling as HTMLElement);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
