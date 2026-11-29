"use client";

import { useLocale, useTranslations } from "next-intl";
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { Btn } from "@/components/ui/Btn";
import type { WeatherDay } from "@/features/weather/types";
import { EVENT_TYPE_STYLES, getEventTypeLabel, type DemandEvent } from "../types";
import { isEventActiveOnDate } from "../utils";
import { WeatherDayCard } from "./WeatherDayCard";

interface Props {
  dateIso: string;
  allEvents: DemandEvent[];
  /** Weather for `dateIso` — present only when a single location is selected. */
  weather?: WeatherDay;
  onAddEvent: () => void;
  onOpenEvent: (event: DemandEvent) => void;
  onClose: () => void;
}

const LIST_WIDTH = 480;

export function EventDayDetailDrawer({ dateIso, allEvents, weather, onAddEvent, onOpenEvent, onClose }: Props) {
  const t = useTranslations("Dashboard.events.dayDetail");
  const tTypes = useTranslations("Dashboard.events.types");
  const locale = useLocale();
  const intlLocale = locale === "en" ? "en-US" : "uk-UA";

  const dayEvents = allEvents.filter((ev) => isEventActiveOnDate(ev, dateIso));
  const formattedDate = new Date(`${dateIso}T00:00:00`).toLocaleDateString(intlLocale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <DetailDrawer
      isOpen
      onClose={onClose}
      title={t("drawerTitle", { date: formattedDate })}
      width={LIST_WIDTH}
    >
      {weather && <WeatherDayCard weather={weather} />}
      {dayEvents.length === 0 ? (
        <div style={{ textAlign: "center", padding: "24px 0" }}>
          <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 13, marginBottom: 14 }}>{t("emptyState")}</p>
          <Btn size="sm" onClick={onAddEvent}>{t("addEventButton")}</Btn>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
            {dayEvents.map((ev) => {
              const style = EVENT_TYPE_STYLES[ev.eventType];
              const label = getEventTypeLabel(tTypes, ev.eventType);
              return (
                <button
                  type="button"
                  key={ev.id}
                  onClick={() => onOpenEvent(ev)}
                  style={{
                    background: "#111827",
                    border: "1px solid #1F2937",
                    borderRadius: 10,
                    padding: "10px 12px",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 600 }}>{ev.name}</span>
                    <span
                      style={{
                        background: style.bg,
                        color: style.color,
                        fontSize: 10,
                        borderRadius: 5,
                        padding: "2px 8px",
                        flexShrink: 0,
                      }}
                    >
                      {label}
                    </span>
                  </div>
                  <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>{ev.startsAt} – {ev.endsAt}</span>
                </button>
              );
            })}
          </div>
          <Btn size="sm" variant="ghost" onClick={onAddEvent}>{t("addAnotherButton")}</Btn>
        </>
      )}
    </DetailDrawer>
  );
}
