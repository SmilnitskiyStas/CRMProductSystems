"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { Btn } from "@/components/ui/Btn";
import { zoneTypeMeta } from "@/features/locations/lib/zoneTypes";
import type { ItemStatus, StoreZone } from "../types";

const STATUS_CONFIG: Record<ItemStatus | "empty", { color: string; bg: string; border: string }> = {
  safe: { color: "#22c55e", bg: "#0d2818", border: "#166534" },
  warning: { color: "#f59e0b", bg: "#261c05", border: "#854d0e" },
  critical: { color: "#ef4444", bg: "#2a0a0a", border: "#991b1b" },
  expired: { color: "#F87171", bg: "#2D0F0F", border: "#991B1B" },
  empty: { color: "#CBD5E1", bg: "#10141D", border: "#374151" },
  sold_out: { color: "var(--text-secondary)", bg: "#111827", border: "#4B5563" },
  needs_verification: { color: "#A78BFA", bg: "#1E1B2E", border: "#7C3AED" },
};

// Fallback for any status value the backend emits that isn't mapped above yet —
// mirrors the same defensive pattern in AttentionTable.tsx / CooperationBadges.tsx.
const DEFAULT_STATUS_CONFIG = { color: "var(--text-secondary)", bg: "#111827", border: "#4B5563" };

interface Props {
  zones: StoreZone[] | undefined;
  isLoading: boolean;
  isError?: boolean;
  onRetry?: () => void;
}

export function StoreMap({ zones = [], isLoading, isError, onRetry }: Props) {
  const t = useTranslations("Dashboard.dashboard.storeMap");
  const tStatus = useTranslations("Dashboard.dashboard.status");
  const tCommon = useTranslations("Common");
  const multipleLocations = new Set(zones.map((z) => z.locationId).filter(Boolean)).size > 1;

  return (
    <div style={{ background: "#161B26", border: "1px solid #1F2937", borderRadius: 12, overflow: "hidden" }}>
      <div
        style={{
          padding: "16px 20px",
          borderBottom: "1px solid #1F2937",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <h2 style={{ color: "#E8EDF5", fontSize: 15, fontWeight: 600, margin: 0 }}>{t("title")}</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {(["safe", "warning", "critical", "expired"] as ItemStatus[]).map((s) => {
            const cfg = STATUS_CONFIG[s] ?? DEFAULT_STATUS_CONFIG;
            return (
              <div key={s} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 2,
                    background: cfg.color,
                    display: "inline-block",
                  }}
                />
                <span style={{ color: "var(--text-secondary)", fontSize: 11 }}>
                  {tStatus(s)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ padding: 20 }}>
        {isLoading ? (
          <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13, textAlign: "center", padding: "24px 0" }}>
            {tCommon("loading")}
          </div>
        ) : isError ? (
          <div role="alert" style={{ color: "#F87171", fontSize: 13 }}>
            <p>{t("loadError")}</p>
            {onRetry && <Btn variant="ghost" size="sm" onClick={onRetry}>{t("retry")}</Btn>}
          </div>
        ) : zones.length === 0 ? (
          <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{t("empty")}</p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: 12,
            }}
          >
            {zones.map((zone) => {
              const cfg = STATUS_CONFIG[zone.status] ?? DEFAULT_STATUS_CONFIG;
              const meta = zoneTypeMeta(zone.type);
              const icon = meta.icon;
              const total = zone.safe + zone.warning + zone.critical + zone.expired;
              const statusLabel = zone.status === "empty" ? t(meta.holdsStock ? "noStock" : "mapMarker") : tStatus(zone.status);
              return (
                <div
                  key={zone.id}
                  title={`${tStatus("safe")}: ${zone.safe} · ${tStatus("warning")}: ${zone.warning} · ${tStatus("critical")}: ${zone.critical} · ${tStatus("expired")}: ${zone.expired}`}
                  style={{
                    background: cfg.bg,
                    border: `1px solid ${cfg.border}`,
                    borderRadius: 10,
                    padding: "14px 16px",
                    cursor: "default",
                    transition: "transform 0.1s",
                  }}
                  onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.transform = "translateY(-1px)")}
                  onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.transform = "none")}
                >
                  <div style={{ fontSize: 20, marginBottom: 8 }}>{icon}</div>
                  <div style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 600, marginBottom: 4, lineHeight: 1.3 }}>
                    {zone.isUnassigned ? t("unassigned") : zone.name}
                  </div>
                  {multipleLocations && zone.locationName && <div style={{ color: "var(--text-secondary)", fontSize: 11, marginBottom: 8 }}>{zone.locationName}</div>}
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "2px 8px",
                      borderRadius: 5,
                      background: `color-mix(in srgb, ${cfg.color} 8%, transparent)`,
                      marginBottom: 10,
                    }}
                  >
                    <span
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: "50%",
                        background: cfg.color,
                        display: "inline-block",
                      }}
                    />
                    <span style={{ color: cfg.color, fontSize: 11, fontWeight: 600 }}>
                      {statusLabel}
                    </span>
                  </div>
                  {(meta.holdsStock || total > 0) && <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                      <ZoneStat value={zone.safe} color="#22c55e" label={tStatus("safe")} />
                      <ZoneStat value={zone.warning} color="#f59e0b" label={tStatus("warning")} />
                      <ZoneStat value={zone.critical} color="#ef4444" label={tStatus("critical")} />
                      <ZoneStat value={zone.expired} color="#F87171" label={tStatus("expired")} />
                    </div>
                    <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, marginTop: 6 }}>{t("batchCount", { count: total })}</div>
                  </>}
                  {zone.isUnassigned && <p style={{ color: "var(--text-secondary)", fontSize: 11, lineHeight: 1.5, marginBottom: 0 }}>{t("unassignedHint")}</p>}
                  {(zone.unplaced ?? 0) > 0 && <p style={{ color: "var(--text-secondary)", fontSize: 11, lineHeight: 1.5, marginBottom: 0 }}>{t("unplacedHint", { count: zone.unplaced! })}</p>}
                  {zone.locationId && <Link href={meta.holdsStock ? `/locations/${zone.locationId}/zones/${zone.id}/shelves` : `/locations/${zone.locationId}/floor-plan`} style={{ display: "inline-block", color: "#93C5FD", fontSize: 12, marginTop: 10 }}>{t(meta.holdsStock ? "openZone" : "openPlan")} →</Link>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ZoneStat({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
      <span style={{ color, fontSize: 10, fontWeight: 600 }}>{label}</span>
      <span style={{ color: value > 0 ? color : "hsl(var(--muted-foreground))", fontSize: 12, fontFamily: "monospace", fontWeight: 600 }}>
        {value}
      </span>
    </div>
  );
}
