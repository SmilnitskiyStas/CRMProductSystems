"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { TrendIndicator } from "@/components/ui/TrendIndicator";
import type { DashboardStats, ExpirySummaryCompareDto } from "../types";

interface StatCard {
  label: string;
  key: keyof DashboardStats;
  color: string;
  bg: string;
  bgHover: string;
  border: string;
  dot: string;
}

interface Props {
  stats: DashboardStats | undefined;
  isLoading: boolean;
  /** Period-over-period comparison (ADR-016). `previous` in it is null until the worker snapshot exists. */
  compare?: ExpirySummaryCompareDto;
}

export function StatsCards({ stats, isLoading, compare }: Props) {
  const t = useTranslations("Dashboard.dashboard.status");
  const tCard = useTranslations("Dashboard.dashboard.statsCards");

  const CARDS: StatCard[] = [
    { label: t("safe"), key: "safe", color: "#22c55e", bg: "#0d2818", bgHover: "#112f1c", border: "#166534", dot: "#22c55e" },
    { label: t("warning"), key: "warning", color: "#f59e0b", bg: "#261c05", bgHover: "#2e2006", border: "#854d0e", dot: "#f59e0b" },
    { label: t("critical"), key: "critical", color: "#ef4444", bg: "#2a0a0a", bgHover: "#310c0c", border: "#991b1b", dot: "#ef4444" },
    { label: t("expired"), key: "expired", color: "var(--text-secondary)", bg: "#141414", bgHover: "#1a1a1a", border: "#374151", dot: "#6b7280" },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {CARDS.map((card) => {
        const current = stats?.[card.key] ?? 0;
        const previous = compare?.previous ? compare.previous[card.key] ?? null : null;
        return (
          <Link
            key={card.key}
            href={`/stock?status=${card.key}`}
            style={{
              background: card.bg,
              border: `1px solid ${card.border}`,
              borderRadius: 12,
              padding: "20px 24px",
              display: "block",
              textDecoration: "none",
              transition: "background 0.15s",
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = card.bgHover; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = card.bg; }}
          >
            <div className="flex items-center gap-2 mb-3">
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: card.dot,
                  display: "inline-block",
                  flexShrink: 0,
                }}
              />
              <span style={{ color: "#8A94A8", fontSize: 12, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                {card.label}
              </span>
            </div>
            <div style={{ color: card.color, fontSize: 40, fontWeight: 700, lineHeight: 1 }}>
              {isLoading ? (
                <span style={{ color: "#374151", fontSize: 24 }}>—</span>
              ) : (
                current
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
              <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 12 }}>{tCard("unitLabel")}</span>
              {!isLoading && <TrendIndicator current={current} previous={previous} size="sm" />}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
