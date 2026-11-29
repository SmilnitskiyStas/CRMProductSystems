"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@/components/ui/Modal";
import { Btn } from "@/components/ui/Btn";
import { inputStyle, labelStyle } from "@/components/ui/fieldStyles";
import type { LocationZoneDto, ZoneEquipment } from "../types";
import { useCreateZone } from "../hooks/useFloorPlan";

import { ZONE_PALETTE_TYPES, zoneTypeMeta } from "../lib/zoneTypes";
import { equipmentGeometry, formatCm } from "../lib/equipmentLayout";
import { EquipmentPreview } from "./EquipmentPreview";

const ZONE_TYPE_VALUES = ZONE_PALETTE_TYPES;

const TEMP_TYPES = new Set(["fridge", "freezer"]);

interface Props {
  locationId: string;
  initialType?: string;
  onCreated: (zone: LocationZoneDto) => void;
  onClose: () => void;
}

export function ZoneDialog({ locationId, initialType, onCreated, onClose }: Props) {
  const t = useTranslations("Dashboard.locations.zoneDialog");
  const tZoneTypes = useTranslations("Dashboard.locations.zoneTypes");
  const tCommon = useTranslations("Common");
  const tEquipment = useTranslations("Dashboard.locations.equipment");
  const createZone = useCreateZone(locationId);
  const [name, setName] = useState("");
  const [type, setType] = useState(initialType ?? "shelf");
  const [shelvesCount, setShelvesCount] = useState(1);
  const [tempMin, setTempMin] = useState<string>("");
  const [tempMax, setTempMax] = useState<string>("");
  const [useEquipment, setUseEquipment] = useState(true);
  const [equipment, setEquipment] = useState<ZoneEquipment>({ widthCm: 100, depthCm: 50, wallCm: 3, rows: 3, columns: 2, dividerCm: 1, compartmentRows: 1, compartmentColumns: 1 });

  const showTemp = TEMP_TYPES.has(type);
  const holdsStock = zoneTypeMeta(type).holdsStock;
  const withEquipment = holdsStock && useEquipment;
  const geometry = equipmentGeometry(equipment);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || (withEquipment && geometry.error)) return;
    createZone.mutate(
      {
        name: name.trim(),
        type,
        shelvesCount: withEquipment ? geometry.sections! : shelvesCount,
        ...(withEquipment ? { equipment } : {}),
        tempMin: showTemp && tempMin !== "" ? Number(tempMin) : null,
        tempMax: showTemp && tempMax !== "" ? Number(tempMax) : null,
      },
      {
        onSuccess: (zone) => {
          onCreated(zone);
          onClose();
        },
      }
    );
  }

  return (
    <Modal title={t("title")} onClose={onClose} width={760}>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <label htmlFor="zone-name" style={labelStyle}>{t("nameLabel")}</label>
            <input
              style={inputStyle}
              id="zone-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("namePlaceholder")}
              autoFocus
              required
            />
          </div>

          <div>
            <label htmlFor="zone-type" style={labelStyle}>{t("typeLabel")}</label>
            <select
              style={inputStyle}
              id="zone-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              {ZONE_TYPE_VALUES.map((value) => (
                <option key={value} value={value}>
                  {tZoneTypes(value)}
                </option>
              ))}
            </select>
          </div>

          {holdsStock && (
            <label style={{ display: "flex", gap: 8, alignItems: "center", color: "#E8EDF5", fontSize: 13 }}>
              <input type="checkbox" checked={useEquipment} onChange={(e) => setUseEquipment(e.target.checked)} />
              {tEquipment("enabled")}
            </label>
          )}

          {withEquipment ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 20 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--text-secondary)" }}>{tEquipment("hint")}</p>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  {([
                    ["widthCm", 10, 2000, 0.5], ["depthCm", 10, 2000, 0.5],
                    ["wallCm", 0, 100, 0.5], ["dividerCm", 0, 100, 0.5],
                    ["rows", 1, 20, 1], ["columns", 1, 20, 1],
                    ["basketWidthCm", 1, 2000, 0.5], ["basketDepthCm", 1, 2000, 0.5],
                    ["compartmentRows", 1, 10, 1], ["compartmentColumns", 1, 10, 1],
                  ] as const).map(([field, min, max, step]) => (
                    <label key={field} style={{ ...labelStyle, marginBottom: 0 }}>
                      {tEquipment(field)}
                      <input
                        type="number" min={min} max={max} step={step}
                        value={equipment[field] ?? ""}
                        placeholder={field.startsWith("basket") ? tEquipment("automatic") : undefined}
                        required={!field.startsWith("basket")}
                        style={{ ...inputStyle, marginTop: 5 }}
                        onChange={(e) => setEquipment((prev) => ({ ...prev, [field]: e.target.value === "" && field.startsWith("basket") ? null : Number(e.target.value) }))}
                      />
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ color: "#E8EDF5", fontWeight: 600, fontSize: 13 }}>{tEquipment("previewLabel")}</div>
                {geometry.error ? (
                  <p role="alert" style={{ color: "#F87171", fontSize: 13, lineHeight: 1.5 }}>{tEquipment(geometry.error)}</p>
                ) : (
                  <>
                    <div style={{ width: "100%", aspectRatio: `${equipment.widthCm} / ${equipment.depthCm}`, maxHeight: 320 }}>
                      <EquipmentPreview equipment={equipment} />
                    </div>
                    <div style={{ color: "#E8EDF5", fontSize: 13, lineHeight: 1.7 }}>
                      <div>{tEquipment("basketCount", { count: equipment.rows * equipment.columns })}</div>
                      <div>{tEquipment("sectionCount", { count: geometry.sections })}</div>
                      <div>{tEquipment("basketSize", { width: formatCm(geometry.basketW), depth: formatCm(geometry.basketD) })}</div>
                      <div>{tEquipment("sectionSize", { width: formatCm(geometry.sectionW), depth: formatCm(geometry.sectionD) })}</div>
                    </div>
                    <p style={{ margin: 0, fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>{tEquipment("productHint")}</p>
                  </>
                )}
              </div>
            </div>
          ) : <div>
            <label style={labelStyle}>{t("shelvesCountLabel")}</label>
            <input
              style={inputStyle}
              type="number"
              min={1}
              value={shelvesCount}
              onChange={(e) => setShelvesCount(Math.max(1, Number(e.target.value)))}
            />
          </div>}

          {showTemp && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div>
                <label style={labelStyle}>{t("tempMinLabel")}</label>
                <input
                  style={inputStyle}
                  type="number"
                  value={tempMin}
                  onChange={(e) => setTempMin(e.target.value)}
                  placeholder={t("tempMinPlaceholder")}
                />
              </div>
              <div>
                <label style={labelStyle}>{t("tempMaxLabel")}</label>
                <input
                  style={inputStyle}
                  type="number"
                  value={tempMax}
                  onChange={(e) => setTempMax(e.target.value)}
                  placeholder={t("tempMaxPlaceholder")}
                />
              </div>
            </div>
          )}

          {createZone.isError && <p role="alert" style={{ color: "#F87171", fontSize: 13 }}>{createZone.error.message}</p>}
          <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
            <Btn variant="ghost" onClick={onClose} style={{ flex: 1, justifyContent: "center" }}>
              {tCommon("cancel")}
            </Btn>
            <Btn type="submit" disabled={createZone.isPending || !name.trim() || !!(withEquipment && geometry.error)} style={{ flex: 2, justifyContent: "center" }}>
              {createZone.isPending ? t("creating") : t("submit")}
            </Btn>
          </div>
        </form>
    </Modal>
  );
}
