"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ANALYTICS_DIRECTIONS, normalizeLegacyAnalyticsTabs, type AnalyticsDirection } from "@/features/analytics/reportCatalog";
import { Pencil, Archive, Shield, ChevronDown, ChevronRight } from "lucide-react";
import {
  useTenantRoles,
  useTenantRoleCapabilities,
  useTenantRoleTabs,
  useCreateTenantRole,
  useUpdateTenantRole,
  useArchiveTenantRole,
} from "../hooks/useTenantRoles";
import { useUsers } from "@/features/users/hooks/useUsers";
import { useModules } from "@/features/modules/hooks/useModules";
import { toggleRoleTabSelection, visibleRoleTabGroups } from "../roleTabModules";
import type { TenantRoleDto, TenantTabDto, TenantTabGroupDto } from "../types";
import { Btn } from "@/components/ui/Btn";
import { Modal } from "@/components/ui/Modal";
import { StatusPill } from "@/components/ui/StatusPill";
import { inputStyle } from "@/components/ui/fieldStyles";

/**
 * Management UI for TenantRole capability templates (ADR-020, TASK-345/346).
 * Rendered as the "Шаблони ролей" tab on /users — caller (page.tsx) gates visibility to
 * enterprise_admin+, mirroring backend's AtLeastEnterpriseAdmin-only TenantRolesController.
 */
export function TenantRolesTab({ creating, onCreateClose }: { creating: boolean; onCreateClose: () => void }) {
  const t = useTranslations("Dashboard.tenantRoles.tab");
  const [showArchived, setShowArchived] = useState(false);
  const { data: roles, isLoading, isError } = useTenantRoles(showArchived);
  const { data: users } = useUsers();
  const [editRole, setEditRole] = useState<TenantRoleDto | null>(null);
  const archiveRole = useArchiveTenantRole();

  // Assigned-user count per template — cheap to derive client-side from the already-fetched
  // users list rather than adding a backend count endpoint.
  const assignedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of users ?? []) {
      if (!u.tenantRoleId) continue;
      counts.set(u.tenantRoleId, (counts.get(u.tenantRoleId) ?? 0) + 1);
    }
    return counts;
  }, [users]);

  async function handleArchive(role: TenantRoleDto) {
    if (!confirm(t("archiveConfirm", { name: role.name }))) return;
    try {
      await archiveRole.mutateAsync(role.id);
    } catch (e) {
      alert((e as Error)?.message ?? t("archiveError"));
    }
  }

  return (
    <div
      style={{
        background: "#111827", border: "1px solid #1F2937",
        borderRadius: 12, padding: "20px 24px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Shield size={18} color="#60A5FA" />
          <h2 style={{ color: "#E8EDF5", fontSize: 16, fontWeight: 600, margin: 0 }}>
            {t("title")}
          </h2>
          {roles && (
            <StatusPill bg="#1F2937" text="#9CA3AF">
              {roles.length}
            </StatusPill>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--text-secondary)", fontSize: 12, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              style={{ width: 13, height: 13, cursor: "pointer", accentColor: "#3B82F6" }}
            />
            {t("showArchived")}
          </label>
        </div>
      </div>

      <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 13, marginTop: -10, marginBottom: 18 }}>
        {t("description")}
      </p>

      {isLoading && (
        <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{t("loading")}</div>
      )}

      {isError && (
        <div style={{ color: "#F87171", fontSize: 13 }}>
          {t("loadError")}
        </div>
      )}

      {!isLoading && !isError && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {roles?.map((role) => (
            <TenantRoleCard
              key={role.id}
              role={role}
              assignedCount={assignedCounts.get(role.id) ?? 0}
              onEdit={() => setEditRole(role)}
              onArchive={() => handleArchive(role)}
              archivePending={archiveRole.isPending}
            />
          ))}

          {(!roles || roles.length === 0) && (
            <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>
              {showArchived ? t("emptyArchived") : t("emptyActive")}
            </div>
          )}
        </div>
      )}

      {creating && <TenantRoleFormModal onClose={onCreateClose} />}
      {editRole && <TenantRoleFormModal role={editRole} onClose={() => setEditRole(null)} />}
    </div>
  );
}

/* ─────────────────────────── Template card ─────────────────────────── */

interface CardProps {
  role: TenantRoleDto;
  assignedCount: number;
  onEdit: () => void;
  onArchive: () => void;
  archivePending: boolean;
}

function TenantRoleCard({ role, assignedCount, onEdit, onArchive, archivePending }: CardProps) {
  const t = useTranslations("Dashboard.tenantRoles.card");
  const { data: groups } = useTenantRoleCapabilities();
  const labelFor = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups ?? []) {
      for (const c of g.capabilities) map.set(c.key, c.labelUa);
    }
    return (key: string) => map.get(key) ?? key;
  }, [groups]);

  return (
    <div
      style={{
        display: "flex", alignItems: "flex-start", justifyContent: "space-between",
        background: "#0D1117",
        border: "1px solid #1F2937", borderRadius: 10,
        padding: "14px 18px", gap: 12,
        opacity: role.isActive ? 1 : 0.6,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
          <span style={{ color: "#E8EDF5", fontSize: 14, fontWeight: 600 }}>
            {role.name}
          </span>
          {!role.isActive && (
            <StatusPill bg="#1F2937" text="#6B7280">
              {t("archived")}
            </StatusPill>
          )}
          <StatusPill bg="#1E3A5F" text="#60A5FA">
            {t("capabilityCount", { count: role.capabilities.length })}
          </StatusPill>
          <StatusPill bg="#062b29" text="#2DD4BF">
            {t("userCount", { count: assignedCount })}
          </StatusPill>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {role.capabilities.length === 0 ? (
            <span style={{ color: "#374151", fontSize: 12 }}>{t("noCapabilities")}</span>
          ) : role.capabilities.map((key) => (
            <StatusPill key={key} bg="#1E3A5F" text="#93C5FD">
              {labelFor(key)}
            </StatusPill>
          ))}
        </div>
      </div>
      {role.isActive && (
        <div style={{ display: "flex", gap: 4, flexShrink: 0, paddingTop: 2 }}>
          <button
            onClick={onEdit}
            title={t("editTitle")}
            style={{ background: "none", border: "none", color: "hsl(var(--muted-foreground))", cursor: "pointer", padding: 5 }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = "#60A5FA"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = "hsl(var(--muted-foreground))"; }}
          >
            <Pencil size={14} />
          </button>
          <button
            onClick={onArchive}
            disabled={archivePending}
            title={t("archiveTitle")}
            style={{ background: "none", border: "none", color: "hsl(var(--muted-foreground))", cursor: archivePending ? "not-allowed" : "pointer", padding: 5 }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = "#F87171"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = "hsl(var(--muted-foreground))"; }}
          >
            <Archive size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── Create/edit modal ─────────────────────────── */

interface FormModalProps {
  role?: TenantRoleDto;
  onClose: () => void;
}

function TenantRoleFormModal({ role, onClose }: FormModalProps) {
  const t = useTranslations("Dashboard.tenantRoles.formModal");
  const { data: groups, isLoading: groupsLoading } = useTenantRoleCapabilities();
  const { data: tabs, isLoading: tabsLoading, isError: tabsError } = useTenantRoleTabs();
  const { data: modules, isLoading: modulesLoading, isError: modulesError } = useModules();
  const visibleTabs = tabs && modules ? visibleRoleTabGroups(tabs, modules.modules) : undefined;
  const create = useCreateTenantRole();
  const update = useUpdateTenantRole();

  const [name, setName] = useState(role?.name ?? "");
  const [capabilities, setCapabilities] = useState<Set<string>>(new Set(role?.capabilities ?? []));
  const analyticsT = useTranslations("Dashboard.analyticsHub");
  const [analyticsDirections, setAnalyticsDirections] = useState<AnalyticsDirection[] | null>(role?.analyticsDirections ?? null);
  const [allowedTabs, setAllowedTabs] = useState(() => normalizeLegacyAnalyticsTabs(role?.allowedTabs ?? []));
  const [error, setError] = useState<string | null>(null);

  const isEdit = !!role;
  const isPending = create.isPending || update.isPending;

  function toggleCap(key: string) {
    setCapabilities((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleTabs(group: TenantTabGroupDto, itemKeys: string[]) {
    const fullGroup = tabs?.find((entry) => entry.groupKey === group.groupKey) ?? group;
    setAllowedTabs((previous) => toggleRoleTabSelection(previous, fullGroup, itemKeys));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!visibleTabs) return;
    setError(null);
    const req = {
      name: name.trim(),
      capabilities: [...capabilities],
      allowedTabs: [...allowedTabs],
    };
    try {
      if (isEdit) {
        const directionUpdate = analyticsDirections === (role.analyticsDirections ?? null)
          ? {}
          : { analyticsDirections, resetAnalyticsDirections: analyticsDirections === null };
        await update.mutateAsync({ id: role.id, data: { ...req, ...directionUpdate } });
      } else {
        await create.mutateAsync({ ...req, analyticsDirections });
      }
      onClose();
    } catch (err) {
      setError((err as Error)?.message ?? t("saveError"));
    }
  }

  return (
    <Modal title={isEdit ? t("editTitle") : t("newTitle")} onClose={onClose} width={520}>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <input
            required
            type="text"
            placeholder={t("namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={inputStyle}
          />

          <div>
            <div style={{ color: "var(--text-secondary)", fontSize: 12, marginBottom: 8 }}>{t("capabilitiesLabel")}</div>
            {groupsLoading && (
              <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{t("loading")}</div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {groups?.map((group) => (
                <div
                  key={group.specialty}
                  style={{
                    background: "#0D1117", border: "1px solid #1F2937",
                    borderRadius: 8, padding: "10px 14px",
                  }}
                >
                  <div style={{ color: "#9CA3AF", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>
                    {group.specialty}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                    {group.capabilities.map((cap) => (
                      <label key={cap.key} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={capabilities.has(cap.key)}
                          onChange={() => toggleCap(cap.key)}
                          style={{ width: 14, height: 14, cursor: "pointer", accentColor: "#3B82F6" }}
                        />
                        <span style={{ color: capabilities.has(cap.key) ? "#E8EDF5" : "hsl(var(--muted-foreground))", fontSize: 13 }}>
                          {cap.labelUa}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <fieldset className="grid gap-2 rounded-lg border border-border p-3 text-sm">
            <legend className="px-1 font-medium">{analyticsT("directionsTitle")}</legend>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={analyticsDirections === null}
                onChange={(event) => setAnalyticsDirections(event.target.checked ? null : [])}
              />
              {analyticsT("inherit")}
            </label>
            {analyticsDirections !== null && (
              <>
                <p className="text-xs text-muted-foreground">{analyticsT("directionsHelp")}</p>
                {ANALYTICS_DIRECTIONS.map((direction) => (
                  <label key={direction} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={analyticsDirections.includes(direction)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setAnalyticsDirections((previous) => checked
                          ? [...(previous ?? []), direction]
                          : (previous ?? []).filter((item) => item !== direction));
                      }}
                    />
                    {analyticsT(`directions.${direction}`)}
                  </label>
                ))}
              </>
            )}
          </fieldset>

          <div>
            <div style={{ color: "var(--text-secondary)", fontSize: 12, marginBottom: 8 }}>{t("tabsLabel")}</div>
            {(tabsLoading || modulesLoading) && (
              <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{t("loading")}</div>
            )}
            {(tabsError || modulesError) && (
              <p role="alert" className="text-sm text-red-400">{t("tabsLoadError")}</p>
            )}
            {visibleTabs && (
              <TabsTree
                groups={visibleTabs}
                allowedTabs={allowedTabs}
                onToggleItem={(group, item) => toggleTabs(group, [item.key])}
                onToggleGroupAll={(group) => toggleTabs(group, group.items.map(({ key }) => key))}
              />
            )}
          </div>

          {error && (
            <div style={{
              color: "#F87171", fontSize: 13, padding: "8px 12px",
              background: "#1F0A0A", borderRadius: 8, border: "1px solid #7F1D1D",
            }}>
              {error}
            </div>
          )}

          <Btn type="submit" fullWidth disabled={isPending || !visibleTabs} style={{ marginTop: 4 }}>
            {isPending ? t("savingButton") : (isEdit ? t("saveChangesButton") : t("createButton"))}
          </Btn>
        </form>
    </Modal>
  );
}

/* ─────────────────────────── Visible-tabs tree (TASK-399) ─────────────────────────── */

interface TabsTreeProps {
  groups: TenantTabGroupDto[];
  allowedTabs: Set<string>;
  onToggleItem: (group: TenantTabGroupDto, item: TenantTabDto) => void;
  onToggleGroupAll: (group: TenantTabGroupDto) => void;
}

/**
 * Two-level tab tree replacing the old flat 10-checkbox list (TASK-398 made the backend
 * catalog hierarchical; this wires the editor up to it). The standalone Dashboard section
 * (`groupKey: null`, always exactly one item) renders as a single bare checkbox with no
 * group header/"select all" affordance — mirrors Sidebar.tsx treating Dashboard as a
 * top-level NavItem rather than a NavGroup. Every other section is a collapsible group
 * (pattern mirrors Sidebar.tsx's own NavGroupSection) with a "select all" checkbox in its
 * header plus one checkbox per page underneath.
 */
function TabsTree({ groups, allowedTabs, onToggleItem, onToggleGroupAll }: TabsTreeProps) {
  const dashboardGroup = groups.find((g) => g.groupKey === null);
  const otherGroups = groups.filter((g) => g.groupKey !== null);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {dashboardGroup && dashboardGroup.items.map((item) => (
        <label
          key={item.key}
          style={{
            display: "flex", alignItems: "center", gap: 8, cursor: "pointer",
            background: "#0D1117", border: "1px solid #1F2937",
            borderRadius: 8, padding: "10px 14px",
          }}
        >
          <input
            type="checkbox"
            checked={allowedTabs.has(item.key)}
            onChange={() => onToggleItem(dashboardGroup, item)}
            style={{ width: 14, height: 14, cursor: "pointer", accentColor: "#3B82F6" }}
          />
          <span style={{ color: allowedTabs.has(item.key) ? "#E8EDF5" : "hsl(var(--muted-foreground))", fontSize: 13, fontWeight: 600 }}>
            {item.labelUa}
          </span>
        </label>
      ))}

      {otherGroups.map((group) => (
        <TabGroupSection
          key={group.groupKey}
          group={group}
          allowedTabs={allowedTabs}
          onToggleItem={onToggleItem}
          onToggleGroupAll={onToggleGroupAll}
        />
      ))}
    </div>
  );
}

interface TabGroupSectionProps {
  group: TenantTabGroupDto;
  allowedTabs: Set<string>;
  onToggleItem: (group: TenantTabGroupDto, item: TenantTabDto) => void;
  onToggleGroupAll: (group: TenantTabGroupDto) => void;
}

/**
 * One collapsible group section — header (expand toggle + group label + "select all") plus
 * its per-page item checkboxes. An item reads as checked when its own key is granted OR the
 * whole group is (backward-compatible group grant). Defaults to expanded — unlike Sidebar.tsx's
 * nav (which auto-collapses inactive groups to save space), this is a config editor where an
 * admin benefits from seeing everything they're about to grant.
 */
function TabGroupSection({ group, allowedTabs, onToggleItem, onToggleGroupAll }: TabGroupSectionProps) {
  const t = useTranslations("Dashboard.tenantRoles.formModal");
  const [expanded, setExpanded] = useState(true);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const { groupKey } = group;
  const checkedCount = group.items.filter(
    (item) => allowedTabs.has(item.key) || (groupKey != null && allowedTabs.has(groupKey)),
  ).length;
  const allChecked = group.items.length > 0 && checkedCount === group.items.length;
  const someChecked = checkedCount > 0 && !allChecked;

  // Indeterminate is a DOM property, not an HTML attribute — must be set imperatively.
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someChecked;
  }, [someChecked]);

  return (
    <div style={{ background: "#0D1117", border: "1px solid #1F2937", borderRadius: 8, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 14px" }}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{
            display: "flex", alignItems: "center", gap: 6,
            background: "none", border: "none", padding: 0, cursor: "pointer",
            color: "#9CA3AF", fontSize: 11, fontWeight: 700,
            textTransform: "uppercase", letterSpacing: "0.05em",
          }}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {group.groupLabelUa}
        </button>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", color: "var(--text-secondary)", fontSize: 11 }}>
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={allChecked}
            onChange={() => onToggleGroupAll(group)}
            style={{ width: 13, height: 13, cursor: "pointer", accentColor: "#3B82F6" }}
          />
          {t("selectAllGroup")}
        </label>
      </div>

      {expanded && (
        <div style={{ display: "flex", flexDirection: "column", gap: 7, padding: "2px 14px 12px 34px" }}>
          {group.items.map((item) => {
            const checked = allowedTabs.has(item.key) || (groupKey != null && allowedTabs.has(groupKey));
            return (
              <label key={item.key} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleItem(group, item)}
                  style={{ width: 14, height: 14, cursor: "pointer", accentColor: "#3B82F6" }}
                />
                <span style={{ color: checked ? "#E8EDF5" : "hsl(var(--muted-foreground))", fontSize: 13 }}>
                  {item.labelUa}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
