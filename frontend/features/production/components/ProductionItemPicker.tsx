"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { inputStyle } from "@/components/ui/fieldStyles";
import { useProductionItems } from "../hooks/useProduction";
import type { ItemSlimDto } from "../types";

export function ProductionItemPicker({ value, purpose, label, placeholder, disabled, selectedName, onChange }: {
  value: string;
  purpose: "output" | "ingredient";
  label: string;
  placeholder: string;
  disabled?: boolean;
  selectedName?: string;
  onChange: (item: ItemSlimDto | null) => void;
}) {
  const t = useTranslations("Dashboard.production.itemPicker");
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);
  const [chosen, setChosen] = useState<ItemSlimDto | null>(null);
  const { data: selected = [] } = useProductionItems(purpose, "", value || undefined, !!value && !disabled);
  const { data: options = [], isFetching, isError } = useProductionItems(purpose, debounced, undefined, open && !disabled);
  const busy = isFetching || query !== debounced;
  const display = (chosen?.id === value ? chosen.name : undefined) ?? selected.find(item => item.id === value)?.name ?? selectedName ?? "";

  useEffect(() => {
    const timer = setTimeout(() => { setDebounced(query); setActive(0); }, 250);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  function choose(item: ItemSlimDto) {
    setChosen(item);
    onChange(item);
    setOpen(false);
    setQuery("");
  }

  return <div ref={root} style={{ position: "relative", minWidth: 0 }}>
    <div style={{ position: "relative" }}>
      <Search size={14} style={{ position: "absolute", top: 11, left: 10, color: "var(--text-secondary)", pointerEvents: "none" }} />
      <input role="combobox" aria-label={label} aria-expanded={open} aria-controls={`${id}-list`}
        aria-autocomplete="list" aria-activedescendant={open && !busy && options[active] ? `${id}-${options[active].id}` : undefined}
        autoComplete="off" disabled={disabled} placeholder={placeholder}
        value={open ? query : display}
        onFocus={() => { if (!disabled) { setQuery(""); setOpen(true); } }}
        onChange={event => { setQuery(event.target.value); setOpen(true); onChange(null); }}
        onBlur={event => { if (!root.current?.contains(event.relatedTarget as Node)) setOpen(false); }}
        onKeyDown={event => {
          if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault(); setOpen(true);
            setActive(index => Math.max(0, Math.min(options.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
          }
          if (event.key === "Enter" && open) { event.preventDefault(); if (!busy && options[active]) choose(options[active]); }
        }} style={{ ...inputStyle, paddingLeft: 32, opacity: disabled ? 0.7 : 1 }} />
    </div>
    {open && <div id={`${id}-list`} role="listbox" aria-label={label} style={{ position: "absolute", zIndex: 20,
      top: "100%", left: 0, right: 0, marginTop: 4, maxHeight: 220, overflowY: "auto", background: "#111827",
      border: "1px solid #374151", borderRadius: 8, boxShadow: "0 8px 24px #0008" }}>
      {busy || isError || !options.length ? <div role="status" style={{ padding: 12, fontSize: 12, color: "var(--text-secondary)" }}>
        {busy ? t("loading") : isError ? t("error") : t("empty")}
      </div> : options.map((item, index) => <div key={item.id} id={`${id}-${item.id}`} role="option"
        aria-selected={item.id === value} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)}
        onClick={() => choose(item)} style={{ padding: "9px 12px", cursor: "pointer", fontSize: 13,
          color: "hsl(var(--foreground))", background: index === active ? "#1D3461" : "transparent" }}>
        {item.name} <span style={{ color: "var(--text-secondary)", fontSize: 11 }}>· {item.unit}</span>
      </div>)}
      {!busy && options.length === 50 && <div style={{ padding: 10, fontSize: 11, color: "var(--text-secondary)" }}>{t("narrowSearch")}</div>}
    </div>}
  </div>;
}
