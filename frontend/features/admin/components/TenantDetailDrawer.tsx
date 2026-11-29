"use client";

import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { X, Save, Users, Building2, Package, TrendingUp } from "lucide-react";
import { useTenant, useUpdatePlan, useUpdateModules, useActivateTenant, useDeactivateTenant } from "../hooks/useAdmin";
import {
  PLAN_COLORS,
  ALL_MODULES, ALL_PLANS,
} from "../types";
import type { TenantDto } from "../types";
import { Btn } from "@/components/ui/Btn";
import { StatusPill } from "@/components/ui/StatusPill";

interface Props {
  tenantId: string;
  onClose: () => void;
}

function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleString(locale, {
    day: "2-digit", month: "2-digit", year: "numeric",
  });
}

function formatSales(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function UsageCard({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: string | number; color: string }) {
  return (
    <div
      style={{
        background: "#0D1117",
        border: "1px solid #1F2937",
        borderRadius: 8,
        padding: "12px 14px",
        display: "flex",
        alignItems: "center",
        gap: 12,
      }}
    >
      <div style={{ color, opacity: 0.8 }}>{icon}</div>
      <div>
        <div style={{ color, fontSize: 18, fontWeight: 700, lineHeight: 1 }}>{value}</div>
        <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, marginTop: 3 }}>{label}</div>
      </div>
    </div>
  );
}

export function TenantDetailDrawer({ tenantId, onClose }: Props) {
  const t = useTranslations("Dashboard.admin.tenantDetailDrawer");
  const tPlans = useTranslations("Dashboard.admin.plans");
  const tModules = useTranslations("Dashboard.admin.modules");
  const locale = useLocale();
  const intlLocale = locale === "en" ? "en-US" : "uk-UA";
  const { data: tenant, isLoading } = useTenant(tenantId, true);
  const updatePlan    = useUpdatePlan(tenantId);
  const updateModules = useUpdateModules(tenantId);
  const activate      = useActivateTenant();
  const deactivate    = useDeactivateTenant();

  const [editingPlan,    setEditingPlan]    = useState(false);
  const [editingModules, setEditingModules] = useState(false);
  const [selectedPlan,   setSelectedPlan]   = useState("");
  const [selectedMods,   setSelectedMods]   = useState<string[]>([]);

  function startEditPlan(t: TenantDto) {
    setSelectedPlan(t.plan);
    setEditingPlan(true);
  }

  function startEditModules(t: TenantDto) {
    setSelectedMods([...t.modules]);
    setEditingModules(true);
  }

  async function savePlan() {
    await updatePlan.mutateAsync(selectedPlan);
    setEditingPlan(false);
  }

  async function saveModules() {
    await updateModules.mutateAsync(selectedMods);
    setEditingModules(false);
  }

  function toggleMod(m: string) {
    setSelectedMods((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m],
    );
  }

  function handleToggleActive() {
    if (!tenant) return;
    if (tenant.isActive) {
      deactivate.mutate(tenantId);
    } else {
      activate.mutate(tenantId);
    }
  }

  return (
    <div
      style={{
        width: 440,
        minWidth: 440,
        flexShrink: 0,
        height: "100vh",
        position: "sticky",
        top: 0,
        background: "#080D14",
        borderLeft: "1px solid #1F2937",
        display: "flex",
        flexDirection: "column",
        overflowY: "auto",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "20px 24px",
          borderBottom: "1px solid #1F2937",
          flexShrink: 0,
        }}
      >
        <div style={{ color: "#E8EDF5", fontSize: 15, fontWeight: 600 }}>
          {t("title")}
        </div>
        <button
          onClick={onClose}
          style={{ background: "none", border: "none", color: "var(--text-secondary)", cursor: "pointer", padding: 4 }}
        >
          <X size={18} />
        </button>
      </div>

      {isLoading && (
        <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13, padding: 24 }}>{t("loading")}</div>
      )}

      {!isLoading && !tenant && (
        <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13, padding: 24 }}>{t("notFound")}</div>
      )}

      {tenant && (
        <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Name + status */}
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
              <div style={{ color: "#E8EDF5", fontSize: 18, fontWeight: 700 }}>{tenant.name}</div>
              <StatusPill
                bg={tenant.isActive ? "#052e16" : "#1F1211"}
                text={tenant.isActive ? "#4ADE80" : "#F87171"}
              >
                {tenant.isActive ? t("statusActive") : t("statusDeactivated")}
              </StatusPill>
            </div>
            <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 12 }}>
              {tenant.slug} · {t("registeredPrefix")} {formatDate(tenant.createdAt, intlLocale)}
            </div>
          </div>

          {/* Usage stats */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <UsageCard icon={<Users size={16} />}      label={t("statUsers")}   value={tenant.usage.usersCount}    color="#60A5FA" />
            <UsageCard icon={<Building2 size={16} />}  label={t("statStores")}      value={tenant.usage.storesCount}   color="#A78BFA" />
            <UsageCard icon={<Package size={16} />}    label={t("statProducts")}        value={tenant.usage.productsCount} color="#34D399" />
            <UsageCard icon={<TrendingUp size={16} />} label={t("statSales")}    value={formatSales(tenant.usage.salesLast30Days)} color="#FBBF24" />
          </div>

          {/* Plan section */}
          <div style={{ background: "#0D1117", border: "1px solid #1F2937", borderRadius: 10, padding: "14px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ color: "#9CA3AF", fontSize: 12, fontWeight: 600 }}>{t("planSectionTitle")}</div>
              {!editingPlan && (
                <Btn variant="link" size="sm" onClick={() => startEditPlan(tenant)}>
                  {t("changeButton")}
                </Btn>
              )}
            </div>

            {editingPlan ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {ALL_PLANS.map((p) => {
                    const c = PLAN_COLORS[p];
                    const active = selectedPlan === p;
                    return (
                      <button
                        key={p}
                        onClick={() => setSelectedPlan(p)}
                        style={{
                          padding: "6px 14px",
                          borderRadius: 7,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer",
                          background: active ? c.bg : "#111827",
                          border: `1px solid ${active ? c.border : "#374151"}`,
                          color: active ? c.text : "var(--text-secondary)",
                        }}
                      >
                        {tPlans(p)}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <Btn size="sm" icon={<Save size={13} />} onClick={savePlan} disabled={updatePlan.isPending}>
                    {updatePlan.isPending ? t("saving") : t("saveButton")}
                  </Btn>
                  <Btn size="sm" variant="ghost" onClick={() => setEditingPlan(false)}>
                    {t("cancelButton")}
                  </Btn>
                </div>
              </div>
            ) : (
              <StatusPill
                bg={PLAN_COLORS[tenant.plan]?.bg}
                text={PLAN_COLORS[tenant.plan]?.text}
                style={{ fontSize: 13, padding: "4px 12px" }}
              >
                {tPlans(tenant.plan)}
              </StatusPill>
            )}
          </div>

          {/* Modules section */}
          <div style={{ background: "#0D1117", border: "1px solid #1F2937", borderRadius: 10, padding: "14px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ color: "#9CA3AF", fontSize: 12, fontWeight: 600 }}>{t("modulesSectionTitle")}</div>
              {!editingModules && (
                <Btn variant="link" size="sm" onClick={() => startEditModules(tenant)}>
                  {t("configureButton")}
                </Btn>
              )}
            </div>

            {editingModules ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {ALL_MODULES.map((m) => {
                    const active = selectedMods.includes(m);
                    return (
                      <label
                        key={m}
                        style={{
                          display: "flex", alignItems: "center", gap: 10,
                          padding: "8px 12px",
                          borderRadius: 7,
                          background: active ? "#0F1F3D" : "#111827",
                          border: `1px solid ${active ? "#3B82F6" : "#1F2937"}`,
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleMod(m)}
                          style={{ accentColor: "#3B82F6", width: 14, height: 14, cursor: "pointer" }}
                        />
                        <span style={{ color: active ? "#93C5FD" : "var(--text-secondary)", fontSize: 13 }}>
                          {tModules(m)}
                        </span>
                      </label>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <Btn size="sm" icon={<Save size={13} />} onClick={saveModules} disabled={updateModules.isPending}>
                    {updateModules.isPending ? t("saving") : t("saveButton")}
                  </Btn>
                  <Btn size="sm" variant="ghost" onClick={() => setEditingModules(false)}>
                    {t("cancelButton")}
                  </Btn>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {tenant.modules.length === 0 ? (
                  <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{t("noModulesConnected")}</span>
                ) : tenant.modules.map((m) => (
                  <span
                    key={m}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 6,
                      fontSize: 12,
                      background: "#0F1F3D",
                      border: "1px solid #1E3A5F",
                      color: "#93C5FD",
                    }}
                  >
                    {tModules.has(m) ? tModules(m) : m}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Activate / Deactivate */}
          <div style={{ background: "#0D1117", border: "1px solid #1F2937", borderRadius: 10, padding: "14px 16px" }}>
            <div style={{ color: "#9CA3AF", fontSize: 12, fontWeight: 600, marginBottom: 10 }}>
              {t("accessSectionTitle")}
            </div>
            <Btn
              variant={tenant.isActive ? "danger" : "success"}
              onClick={handleToggleActive}
              disabled={activate.isPending || deactivate.isPending}
            >
              {activate.isPending || deactivate.isPending
                ? t("processing")
                : tenant.isActive
                ? t("deactivateButton")
                : t("activateButton")}
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}
