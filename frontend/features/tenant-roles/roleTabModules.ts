import type { ModuleKey } from "@/features/modules/types";
import { ANALYTICS_REPORTS } from "@/features/analytics/reportCatalog";
import type { TenantTabGroupDto } from "./types";

const groupModules: Partial<Record<string, ModuleKey>> = {
  operations: "inventory",
  sales: "pos",
  procurement: "procurement",
  marketplace: "marketplace",
  auto_service: "auto_service",
  production: "production",
  consumer_app: "mobile_app",
};

const itemModules = new Map<string, ModuleKey>([
  ["/orders/production", "production"],
  ["/analytics/inventory", "analytics"],
  ["/analytics/pos", "analytics"],
  ["/analytics/register-stats", "pos"],
  ["/analytics/production", "production"],
  ["/analytics/mobile-app", "mobile_app"],
]);
for (const report of ANALYTICS_REPORTS) {
  if (report.direction === "marketing") itemModules.set(report.href, "marketing_analytics");
}

export function visibleRoleTabGroups(catalog: TenantTabGroupDto[], modules: readonly ModuleKey[]) {
  const enabled = new Set(modules);
  return catalog.flatMap((group) => {
    const required = group.groupKey ? groupModules[group.groupKey] : undefined;
    if (required && !enabled.has(required)) return [];

    const items = group.items.filter(({ key }) => {
      const module = itemModules.get(key);
      return !module || enabled.has(module);
    });
    return items.length ? [{ ...group, items }] : [];
  });
}

export function toggleRoleTabSelection(
  selected: ReadonlySet<string>,
  fullGroup: TenantTabGroupDto,
  itemKeys: readonly string[],
) {
  const { groupKey, items } = fullGroup;
  const next = new Set(selected);

  // Expand a legacy group grant before editing its visible subset, preserving hidden grants.
  if (groupKey && next.delete(groupKey)) {
    for (const item of items) next.add(item.key);
  }

  const allChecked = itemKeys.every((key) => next.has(key));
  for (const key of itemKeys) {
    if (allChecked) next.delete(key);
    else next.add(key);
  }

  if (groupKey && items.every(({ key }) => next.has(key))) {
    for (const item of items) next.delete(item.key);
    next.add(groupKey);
  }
  return next;
}
