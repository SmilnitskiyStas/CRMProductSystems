import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useStoreContext } from "@/lib/useStoreContext";
import uk from "@/messages/uk.json";
import type { CompetitorPreferences, CompetitorPriceComparison, CompetitorPriceOffer } from "../types";
import { CompetitorPricesPage } from "./CompetitorPricesPage";

const { get, post, put } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: { get, post, put } }));

const copy = uk.Dashboard.competitorPrices;
const catalogGet = vi.fn();
const preferencesGet = vi.fn();
const storeId = "eeeeffff-aaaa-bbbb-cccc-ddddeeee0000";
const businessPreferences: CompetitorPreferences = {
  locationId: null,
  city: null,
  retailerIds: ["atb", "varus"],
  retailers: [{ id: "atb", name: "АТБ" }, { id: "varus", name: "VARUS" }],
  hasPreferences: false,
  inherited: false,
  canEdit: true,
};
const offer: CompetitorPriceOffer = {
  retailer: "VARUS",
  price: 61.9,
  currency: "UAH",
  status: "available",
  url: "https://varus.ua/coca-cola",
  checkedAt: "2026-11-24T10:00:00Z",
};

const cocaCola: CompetitorPriceComparison = {
  itemId: "item-1",
  itemName: "Coca-Cola",
  barcodes: ["5449000028921"],
  ownPrice: 63,
  currency: "UAH",
  offers: [
    {
      ...offer,
      promotions: [
        { price: 61.9, regularPrice: 68, startsAt: null, endsAt: "2026-11-25T10:00:00Z", state: "active", title: "Знижка", url: "https://varus.ua/coca-cola" },
        { price: 49.9, regularPrice: 68, startsAt: "2026-11-27T10:00:00Z", endsAt: null, state: "upcoming", title: null, url: null },
      ],
    },
    { ...offer, retailer: "NOVUS", status: "outOfStock", price: 35 },
    { ...offer, retailer: "ATB", currency: "EUR", price: 1 },
  ],
};
const pepsi = { ...cocaCola, itemId: "item-2", itemName: "Pepsi", ownPrice: 55, offers: [offer] };
const fanta = { ...cocaCola, itemId: "item-3", itemName: "Fanta", ownPrice: 61.9, offers: [offer] };
const water = { ...cocaCola, itemId: "item-4", itemName: "Water", ownPrice: null, offers: [] };

function response(items: CompetitorPriceComparison[], page = 1, totalPages = 1, totalCount = items.length) {
  return { items, totalCount, page, pageSize: 20, totalPages };
}

async function renderPage(check: (host: HTMLDivElement) => Promise<void>) {
  const originalScope = useStoreContext.getState();
  useStoreContext.setState({ selectedStoreIds: [], hasHydrated: true, initialized: true });
  get.mockImplementation((path: string, options: RequestInit) => {
    if (path === "/api/locations") return Promise.resolve([{ id: storeId, name: "Тестова точка", isActive: true }]);
    if (path.startsWith("/api/competitor-prices/preferences")) return preferencesGet(path, options);
    return catalogGet(path, options);
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient();
  try {
    await act(async () => root.render(
      <NextIntlClientProvider locale="uk" timeZone="Europe/Kyiv" messages={uk}>
        <QueryClientProvider client={client}><CompetitorPricesPage /></QueryClientProvider>
      </NextIntlClientProvider>,
    ));
    await check(host);
  } finally {
    await act(async () => root.unmount());
    useStoreContext.setState(originalScope);
    client.clear();
    host.remove();
    get.mockReset();
    post.mockReset();
    put.mockReset();
    catalogGet.mockReset();
    preferencesGet.mockReset();
  }
}

function waitForText(host: HTMLElement, text: string) {
  return vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 15)); });
    expect(host.textContent).toContain(text);
  });
}

function rowTexts(host: HTMLElement) {
  return [...host.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
}

it("loads the full catalog on mount and compares only available current prices in the catalog currency", async () => {
  preferencesGet.mockResolvedValue(businessPreferences);
  catalogGet.mockResolvedValue(response([cocaCola, pepsi, fanta, water]));

  await renderPage(async (host) => {
    await waitForText(host, "Coca-Cola");
    expect(get).toHaveBeenCalledWith("/api/competitor-prices?page=1&pageSize=20", { signal: expect.any(AbortSignal) });
    const [loss, win, tie, empty] = rowTexts(host);
    expect(host.querySelector("thead")?.textContent).toContain(`${copy.ownPrice}, ${copy.currencyUnit}`);
    expect(loss).not.toContain(copy.currencyUnit);
    expect(loss).toMatch(/€|EUR/);
    expect(loss).toContain("63,00");
    expect(loss).toContain("61,90");
    expect(loss).toContain(copy.higher.split("{")[0]);
    expect(loss).toContain("1,10");
    expect(loss).toContain(copy.activePromotion);
    expect(loss).toContain(copy.upcomingPromotion);
    expect(loss).toContain(copy.outOfStock);
    expect(host.querySelector("tbody details")?.hasAttribute("open")).toBe(false);
    expect(host.querySelector(`tbody details time[datetime="${offer.checkedAt}"]`)).toBeTruthy();
    expect(win).toContain(copy.cheaper.split("{")[0]);
    expect(tie).toContain(copy.same);
    expect(empty).toContain(copy.noComparison);
    expect(host.querySelector('time[datetime="2026-11-27T10:00:00Z"]')).toBeTruthy();
    expect(host.querySelector("tbody a")?.getAttribute("href")).toBe(offer.url);
  });
});

it("selects rows across catalog pages, then shows the full selected set and can clear it", async () => {
  preferencesGet.mockResolvedValue(businessPreferences);
  catalogGet
    .mockResolvedValueOnce(response([cocaCola, pepsi], 1, 2, 3))
    .mockResolvedValueOnce(response([fanta], 2, 2, 3))
    .mockResolvedValue(response([fanta], 1, 1, 1));
  post.mockResolvedValue(response([cocaCola, fanta]));

  await renderPage(async (host) => {
    await waitForText(host, "Pepsi");
    const checkbox = host.querySelector<HTMLInputElement>("tbody input")!;
    await act(async () => checkbox.click());
    expect(host.querySelector<HTMLInputElement>("thead input")?.indeterminate).toBe(true);

    const next = [...host.querySelectorAll("button")].find((button) => button.textContent === uk.Common.next)!;
    await act(async () => next.click());
    await waitForText(host, "Fanta");
    await act(async () => host.querySelector<HTMLInputElement>("thead input")!.click());

    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Fanta");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 310)); });
    expect(get).toHaveBeenCalledWith(
      "/api/competitor-prices?page=1&pageSize=20&search=Fanta", { signal: expect.any(AbortSignal) },
    );
    await waitForText(host, "Fanta");
    expect(post).not.toHaveBeenCalled();

    const selected = [...host.querySelectorAll("button")].find((button) => button.textContent === copy.selectedProducts.replace("{count}", "2"))!;
    await act(async () => selected.click());
    await waitForText(host, "Coca-Cola");
    expect(post).toHaveBeenCalledWith(
      "/api/competitor-prices/selection", { itemIds: ["item-1", "item-3"], page: 1, pageSize: 20, search: undefined }, { signal: expect.any(AbortSignal) },
    );
    expect(search.value).toBe("");
    expect(rowTexts(host)).toHaveLength(2);
    expect(rowTexts(host).join()).not.toContain("Pepsi");

    const clear = [...host.querySelectorAll("button")].find((button) => button.textContent === copy.clearSelection)!;
    await act(async () => clear.click());
    expect(host.textContent).toContain(copy.noSelection);
  });
});

it("follows the global store and saves its city and retailer preferences", async () => {
  let locationPreferences: CompetitorPreferences = {
    ...businessPreferences, locationId: storeId, city: "Київ", retailerIds: ["varus"], hasPreferences: true, inherited: true,
  };
  preferencesGet.mockImplementation((path: string) =>
    Promise.resolve(path.includes("locationId") ? locationPreferences : businessPreferences));
  catalogGet.mockResolvedValue(response([cocaCola]));
  post.mockResolvedValue(response([cocaCola]));
  put.mockImplementation((_path: string, selection: Partial<CompetitorPreferences>) => {
    locationPreferences = { ...locationPreferences, ...selection, inherited: false };
    return Promise.resolve(locationPreferences);
  });

  await renderPage(async (host) => {
    await waitForText(host, "Coca-Cola");
    expect(host.querySelector("select")).toBeNull();
    await act(async () => useStoreContext.setState({ selectedStoreIds: [storeId] }));
    await waitForText(host, copy.preferencesInherited);
    expect(get).toHaveBeenCalledWith(
      `/api/competitor-prices?page=1&pageSize=20&locationId=${storeId}`, { signal: expect.any(AbortSignal) },
    );

    const configure = [...host.querySelectorAll("button")].find((button) => button.textContent === copy.preferencesTitle)!;
    await act(async () => configure.click());
    const city = host.querySelector<HTMLInputElement>('input[name="city"]')!;
    expect(city.value).toBe("Київ");
    const [atb, varus] = [...host.querySelectorAll<HTMLInputElement>('input[name="retailerIds"]')];
    expect(varus.checked).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(city, " Львів ");
      city.dispatchEvent(new Event("input", { bubbles: true }));
      atb.click();
      varus.click();
    });
    await act(async () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    await waitForText(host, copy.preferencesSaved);
    expect(put).toHaveBeenCalledWith(
      "/api/competitor-prices/preferences", { locationId: storeId, city: "Львів", retailerIds: ["atb"] },
    );
    expect(host.textContent).not.toContain(copy.preferencesInherited);

    await act(async () => host.querySelector<HTMLInputElement>("tbody input")!.click());
    const selected = [...host.querySelectorAll("button")].find((button) => button.textContent === copy.selectedProducts.replace("{count}", "1"))!;
    await act(async () => selected.click());
    expect(post).toHaveBeenCalledWith(
      "/api/competitor-prices/selection", { itemIds: ["item-1"], page: 1, pageSize: 20, search: undefined, locationId: storeId },
      { signal: expect.any(AbortSignal) },
    );
    await act(async () => useStoreContext.setState({ selectedStoreIds: [storeId, "other-store"] }));
    expect(post).toHaveBeenCalledWith(
      "/api/competitor-prices/selection", { itemIds: ["item-1"], page: 1, pageSize: 20, search: undefined },
      { signal: expect.any(AbortSignal) },
    );
  });
});
