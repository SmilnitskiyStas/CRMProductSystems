"use client";

import { useState } from "react";
import { useFormatter, useTranslations, useLocale } from "next-intl";
import { CheckCheck } from "lucide-react";
import { useNotificationHistory, useMarkAsRead, useMarkAllAsRead, useMarkAsUnread } from "../hooks/useNotifications";
import { useLocations } from "@/features/locations/hooks/useLocations";
import { NotificationDetailDrawer } from "./NotificationDetailDrawer";
import { notificationMessage } from "../notificationMessage";
import type { NotificationHistoryItem, NotificationHistoryFilters } from "../types";
import { getEventTypeLabel, getChannelLabel, CHANNEL_ICONS } from "../types";
import { Btn } from "@/components/ui/Btn";
import { Pagination } from "@/components/ui/Pagination";
import { StatusPill } from "@/components/ui/StatusPill";

function formatDate(iso: string, locale: string): string {
  const d = new Date(iso);
  return d.toLocaleString(locale, {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

const STATUS_COLOR: Record<string, { bg: string; text: string }> = {
  sent:    { bg: "#052e16", text: "#4ADE80" },
  failed:  { bg: "#450a0a", text: "#F87171" },
  skipped: { bg: "#1f2937", text: "#9CA3AF" },
  pending: { bg: "#1c1917", text: "#FACC15" },
  integration_pending: { bg: "#172554", text: "#93C5FD" },
};

interface Props {
  filters: NotificationHistoryFilters;
  onFiltersChange: (updater: (prev: NotificationHistoryFilters) => NotificationHistoryFilters) => void;
}

export function NotificationHistoryList({ filters, onFiltersChange }: Props) {
  const t = useTranslations("Dashboard.notifications.history");
  const tPayload = useTranslations("Dashboard.notifications.history.payload");
  const tEventTypes = useTranslations("Dashboard.notifications.eventTypes");
  const tChannels = useTranslations("Dashboard.notifications.channels");
  const tStatus = useTranslations("Dashboard.notifications.status");
  const locale = useLocale();
  const format = useFormatter();
  const intlLocale = locale === "en" ? "en-US" : "uk-UA";
  const { data: result, isLoading, isFetching } = useNotificationHistory(filters);
  const { data: locations } = useLocations();
  const markAsRead    = useMarkAsRead();
  const markAllAsRead = useMarkAllAsRead();
  const markAsUnread  = useMarkAsUnread();

  const history = result?.items ?? [];
  const page = result?.page ?? filters.page ?? 1;
  const pageSize = result?.pageSize ?? filters.pageSize ?? 20;
  const totalCount = result?.totalCount ?? 0;
  const totalPages = result?.totalPages ?? Math.max(1, Math.ceil(totalCount / pageSize));

  const storeNameById = new Map((locations ?? []).map((l) => [l.id, l.name]));

  // Store only the ID so the drawer always gets the fresh item from the cache
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = history.find((n) => n.id === selectedId) ?? null;

  const unreadCount = history.filter((n) => !n.isRead).length;

  function handleClick(item: NotificationHistoryItem) {
    setSelectedId(item.id);
    if (!item.isRead) markAsRead.mutate(item.id);
  }

  function goToPage(next: number) {
    onFiltersChange((prev) => ({ ...prev, page: next }));
  }

  if (isLoading) {
    return (
      <div style={{ padding: 32, textAlign: "center", color: "hsl(var(--muted-foreground))", fontSize: 14 }}>
        {t("loading")}
      </div>
    );
  }

  if (!history.length) {
    return (
      <div style={{ padding: 32, textAlign: "center", color: "hsl(var(--muted-foreground))", fontSize: 14 }}>
        {t("empty")}
      </div>
    );
  }

  return (
    <>
      {/* Mark all read button */}
      {unreadCount > 0 && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
          <Btn
            size="sm"
            variant="ghost"
            icon={<CheckCheck size={13} />}
            onClick={() => markAllAsRead.mutate()}
            disabled={markAllAsRead.isPending}
          >
            {t("markAllReadButton", { count: unreadCount })}
          </Btn>
        </div>
      )}

      {/* List */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {history.map((item) => {
          const statusMeta = STATUS_COLOR[item.status] ?? STATUS_COLOR.pending;
          const statusLabel = tStatus(item.status in STATUS_COLOR ? item.status : "pending");
          const isUnread   = !item.isRead;
          const storeName  = item.storeId ? storeNameById.get(item.storeId) : undefined;
          const description = notificationMessage(tPayload, item.eventType, item.payload, item.title, format.number);

          return (
            <div
              key={item.id}
              onClick={() => handleClick(item)}
              className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 md:grid-cols-[auto_minmax(0,1fr)_auto]"
              style={{
                background: isUnread ? "#0f172a" : "#111827",
                border: `1px solid ${isUnread ? "#1e3a5f" : "#1F2937"}`,
                borderRadius: 10,
                padding: "12px 16px",
                cursor: "pointer",
                transition: "border-color 0.1s, background 0.1s",
                position: "relative",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor = isUnread ? "#2563EB" : "#374151";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor = isUnread ? "#1e3a5f" : "#1F2937";
              }}
            >
              {/* Unread dot */}
              {isUnread && (
                <div style={{
                  position: "absolute", top: 10, left: 8,
                  width: 6, height: 6, borderRadius: "50%",
                  background: "#3B82F6", flexShrink: 0,
                }} />
              )}

              {/* Channel icon */}
              <div style={{
                width: 36, height: 36, borderRadius: 8,
                background: "#1F2937",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 18, flexShrink: 0, marginLeft: 6,
              }}>
                {CHANNEL_ICONS[item.channel]}
              </div>

              {/* Main info */}
              <div className="min-w-0">
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 3 }}>
                  <span style={{
                    color: isUnread ? "#E8EDF5" : "#D1D5DB",
                    fontSize: 13,
                    fontWeight: isUnread ? 600 : 500,
                  }}>
                    {getEventTypeLabel(tEventTypes, item.eventType)}
                  </span>
                  <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 12 }}>
                    {t("via")} {getChannelLabel(tChannels, item.channel)}
                  </span>
                  {storeName && (
                    <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 12 }}>
                      · {storeName}
                    </span>
                  )}
                </div>
                <div style={{
                  color: "var(--text-secondary)", fontSize: 12,
                  overflowWrap: "anywhere",
                }}>
                  {description}
                </div>
              </div>

              <div className="col-start-2 flex flex-wrap items-center gap-3 md:col-start-auto md:justify-end">
                <StatusPill bg={statusMeta.bg} text={statusMeta.text}>
                  {statusLabel}
                </StatusPill>
                <time dateTime={item.createdAt} className="text-xs text-muted-foreground">
                  {formatDate(item.createdAt, intlLocale)}
                </time>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} totalCount={totalCount} onPageChange={goToPage} />
      )}

      {/* Detail drawer */}
      <NotificationDetailDrawer
        item={selected}
        onClose={() => setSelectedId(null)}
        onMarkUnread={(id) => markAsUnread.mutate(id)}
      />
    </>
  );
}
