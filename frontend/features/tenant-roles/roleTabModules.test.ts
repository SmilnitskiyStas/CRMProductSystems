import { expect, it } from "vitest";
import { toggleRoleTabSelection, visibleRoleTabGroups } from "./roleTabModules";

const catalog = [
  { groupKey: "auto_service", groupLabelUa: "Auto Service", items: [{ key: "/auto-service", labelUa: "Service orders" }] },
  { groupKey: "production", groupLabelUa: "Production", items: [{ key: "/production/overview", labelUa: "Overview" }] },
  {
    groupKey: "procurement", groupLabelUa: "Procurement", items: [
      { key: "/orders", labelUa: "Orders" }, { key: "/orders/production", labelUa: "Production requests" },
    ],
  },
];

it("shows enabled sections and their enabled pages, including optional production in retail", () => {
  const retail = visibleRoleTabGroups(catalog, ["inventory", "pos", "procurement"]);
  expect(retail.map(({ groupKey }) => groupKey)).toEqual(["procurement"]);
  expect(retail[0].items.map(({ key }) => key)).toEqual(["/orders"]);

  const retailWithProduction = visibleRoleTabGroups(catalog, ["procurement", "production"]);
  expect(retailWithProduction.map(({ groupKey }) => groupKey)).toEqual(["production", "procurement"]);
  expect(retailWithProduction[1].items).toEqual(catalog[2].items);
  expect(visibleRoleTabGroups(catalog, ["auto_service"]).map(({ groupKey }) => groupKey)).toEqual(["auto_service"]);
});

it("selects only visible pages and preserves existing hidden grants when editing a legacy group", () => {
  const procurement = catalog[2];
  const visibleKeys = ["/orders"];

  expect(toggleRoleTabSelection(new Set(), procurement, visibleKeys)).toEqual(new Set(["/orders"]));
  expect(toggleRoleTabSelection(new Set(["procurement"]), procurement, visibleKeys))
    .toEqual(new Set(["/orders/production"]));
});
