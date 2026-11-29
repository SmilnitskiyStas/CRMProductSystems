"use client";

import { useTranslations } from "next-intl";
import { equipmentGeometry } from "../lib/equipmentLayout";
import type { ZoneEquipment } from "../types";

/** Scaled top-down equipment frame and basket walls, shared by the form and shelf canvas. */
export function EquipmentPreview({ equipment: e, showSections = true, showLabels = true }: { equipment: ZoneEquipment; showSections?: boolean; showLabels?: boolean }) {
  const t = useTranslations("Dashboard.locations.equipment");
  const geometry = equipmentGeometry(e);
  if (geometry.error) return null;
  const stroke = Math.max(0.2, Math.min(e.widthCm, e.depthCm) / 180);
  return (
    <svg viewBox={`0 0 ${e.widthCm} ${e.depthCm}`} width="100%" height="100%" role="img" aria-label={t("previewLabel")} style={{ display: "block" }}>
      <rect x={0} y={0} width={e.widthCm} height={e.depthCm} rx={2} fill="#1D3447" />
      <rect x={e.wallCm} y={e.wallCm} width={e.widthCm - 2 * e.wallCm} height={e.depthCm - 2 * e.wallCm} fill="#0B1823" stroke="#60A5FA" strokeWidth={stroke} />
      {geometry.baskets.map((basket) => (
        <g key={basket.number}>
          <rect x={basket.x} y={basket.y} width={basket.w} height={basket.h} rx={0.5} fill="#123045" stroke="#94A3B8" strokeWidth={stroke} />
          {showSections && Array.from({ length: e.compartmentRows * e.compartmentColumns }, (_, i) => {
            const x = basket.x + (i % e.compartmentColumns) * (geometry.sectionW + e.dividerCm);
            const y = basket.y + Math.floor(i / e.compartmentColumns) * (geometry.sectionD + e.dividerCm);
            return (
              <g key={i}>
                <rect x={x + stroke} y={y + stroke} width={Math.max(0, geometry.sectionW - 2 * stroke)} height={Math.max(0, geometry.sectionD - 2 * stroke)} fill="#1D4660" stroke="#60A5FA" strokeWidth={stroke / 2} />
                {showLabels && <text x={x + geometry.sectionW / 2} y={y + geometry.sectionD / 2} dominantBaseline="middle" textAnchor="middle" fill="#E8EDF5" fontSize={Math.min(6, geometry.sectionD * 0.35, geometry.sectionW * 0.2)}>
                  {basket.number}{e.compartmentRows * e.compartmentColumns > 1 ? `.${i + 1}` : ""}
                </text>}
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}
