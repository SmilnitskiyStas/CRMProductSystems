import type { ZoneEquipment } from "../types";

export function equipmentGeometry(e: ZoneEquipment) {
  const values = [e.widthCm, e.depthCm, e.wallCm, e.rows, e.columns, e.dividerCm, e.compartmentRows, e.compartmentColumns];
  if (values.some((v) => !Number.isFinite(v)) || e.widthCm < 10 || e.widthCm > 2000 || e.depthCm < 10 || e.depthCm > 2000
    || e.wallCm < 0 || e.wallCm > 100 || e.dividerCm < 0 || e.dividerCm > 100
    || [e.rows, e.columns, e.compartmentRows, e.compartmentColumns].some((v) => !Number.isInteger(v) || v < 1)
    || e.rows > 20 || e.columns > 20 || e.compartmentRows > 10 || e.compartmentColumns > 10
    || [e.basketWidthCm, e.basketDepthCm].some((v) => v != null && (!Number.isFinite(v) || v <= 0 || v > 2000))) {
    return { error: "invalidDimensions" as const };
  }
  const sections = e.rows * e.columns * e.compartmentRows * e.compartmentColumns;
  if (sections > 200) return { error: "tooManySections" as const };
  const innerW = e.widthCm - 2 * e.wallCm;
  const innerD = e.depthCm - 2 * e.wallCm;
  const basketW = e.basketWidthCm ?? (innerW - (e.columns - 1) * e.dividerCm) / e.columns;
  const basketD = e.basketDepthCm ?? (innerD - (e.rows - 1) * e.dividerCm) / e.rows;
  const usedW = e.columns * basketW + (e.columns - 1) * e.dividerCm;
  const usedD = e.rows * basketD + (e.rows - 1) * e.dividerCm;
  const sectionW = (basketW - (e.compartmentColumns - 1) * e.dividerCm) / e.compartmentColumns;
  const sectionD = (basketD - (e.compartmentRows - 1) * e.dividerCm) / e.compartmentRows;
  if (innerW <= 0 || innerD <= 0 || sectionW < 1 || sectionD < 1 || usedW - innerW > 0.000001 || usedD - innerD > 0.000001) {
    return { error: "doesNotFit" as const };
  }
  const x = e.wallCm + (innerW - usedW) / 2;
  const y = e.wallCm + (innerD - usedD) / 2;
  const baskets = Array.from({ length: e.rows * e.columns }, (_, i) => ({
    number: i + 1, x: x + (i % e.columns) * (basketW + e.dividerCm), y: y + Math.floor(i / e.columns) * (basketD + e.dividerCm), w: basketW, h: basketD,
  }));
  return { sections, basketW, basketD, sectionW, sectionD, baskets };
}

export function formatCm(value: number) { return Math.round(value * 100) / 100; }
