import { describe, expect, it } from "vitest";
import type { ZoneEquipment } from "../types";
import { equipmentGeometry } from "./equipmentLayout";
import { parseShelfPlan } from "../hooks/useFloorPlan";

const example: ZoneEquipment = { widthCm: 100, depthCm: 50, wallCm: 3, rows: 3, columns: 2, dividerCm: 1, compartmentRows: 1, compartmentColumns: 1 };
describe("physical equipment layout", () => {
  it("fits six baskets inside the walls and reserves gaps", () => {
    const geometry = equipmentGeometry(example);
    expect(geometry.error).toBeUndefined();
    expect(geometry.sections).toBe(6);
    expect(geometry.basketW).toBe(46.5);
    expect(geometry.basketD).toBe(14);
    expect(geometry.baskets?.[5]).toEqual({ number: 6, x: 50.5, y: 33, w: 46.5, h: 14 });
  });
  it("subdivides every basket into independent product sections", () => {
    const geometry = equipmentGeometry({ ...example, compartmentColumns: 2 });
    expect(geometry.sections).toBe(12);
    expect(geometry.sectionW).toBe(22.75);
  });
  it("rejects baskets that cannot fit, fractional counts and excessive partitions", () => {
    expect(equipmentGeometry({ ...example, basketWidthCm: 50 }).error).toBe("doesNotFit");
    expect(equipmentGeometry({ ...example, rows: 1.5 }).error).toBe("invalidDimensions");
    expect(equipmentGeometry({ ...example, rows: 20, columns: 20 }).error).toBe("tooManySections");
    expect(equipmentGeometry({ ...example, wallCm: 30 }).error).toBe("doesNotFit");
  });
  it("preserves real dimensions and section identities when a plan is loaded for saving", () => {
    const item = { shelfId: "section-1", label: "1.1", x: 64, y: 64, w: 372, h: 112, equipmentCell: { basketNumber: 1, compartmentNumber: 1, widthCm: 46.5, depthCm: 14 } };
    const plan = parseShelfPlan(JSON.stringify({ version: 1, grid: 1, canvasW: 880, canvasH: 480, equipment: { ...example, pixelsPerCm: 8 }, items: [item] }));
    expect(plan.equipment).toEqual({ ...example, pixelsPerCm: 8 });
    expect(plan.items).toEqual([item]);
    expect(parseShelfPlan(null).equipment).toBeUndefined();
  });
});
