// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN_MAX_SIDE, PLAN_MAX_SOURCE_BYTES, PLAN_TARGET_BYTES, prepareFloorPlanFile } from "./floorPlanBackground";

const pdf = vi.hoisted(() => ({ destroy: vi.fn(), render: vi.fn() }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: Promise.resolve({ destroy: pdf.destroy, getPage: async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 1200 * scale }),
    render: () => ({ promise: Promise.resolve(pdf.render()) }),
  }) }) }),
}));

let bitmap: { width: number; height: number; close: ReturnType<typeof vi.fn> };
let encodedSize: number;
let failEncoding: boolean;
const dimensions: [number, number][] = [];

beforeEach(() => {
  bitmap = { width: 8000, height: 6000, close: vi.fn() };
  vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap));
  encodedSize = 200_000;
  failEncoding = false;
  dimensions.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn(), fillRect: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, callback, type) {
    dimensions.push([this.width, this.height]);
    callback(failEncoding ? null : new Blob([new Uint8Array(encodedSize)], { type }));
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("floor plan upload preparation", () => {
  it("downsizes a large photo with the same aspect ratio and compresses to WebP", async () => {
    const plan = await prepareFloorPlanFile(new File([new Uint8Array(8_000_000)], "camera.jpg", { type: "image/jpeg" }));
    expect(plan.naturalW).toBe(PLAN_MAX_SIDE);
    expect(plan.naturalH).toBe(2400);
    expect(plan.blob.size).toBeLessThan(PLAN_TARGET_BYTES);
    expect(plan.blob.type).toBe("image/webp");
    expect(plan.fileName).toBe("plan.webp");
    expect(bitmap.close).toHaveBeenCalledOnce();
  });
  it("keeps an already small original if re-encoding would increase its size", async () => {
    bitmap.width = 600; bitmap.height = 400;
    const file = new File(["small"], "small.png", { type: "image/png" });
    expect((await prepareFloorPlanFile(file)).blob).toBe(file);
  });
  it("reduces dimensions further when a noisy photo exceeds the target size", async () => {
    encodedSize = PLAN_TARGET_BYTES + 1;
    const plan = await prepareFloorPlanFile(new File(["large"], "large.jpg", { type: "image/jpeg" }));
    expect(Math.max(plan.naturalW, plan.naturalH)).toBeLessThanOrEqual(1280);
    expect(dimensions.length).toBeGreaterThan(2);
    expect(plan.naturalW / plan.naturalH).toBeCloseTo(4 / 3, 2);
  });
  it("renders the first PDF page through the same bounded compression path", async () => {
    const file = new File(["pdf"], "plan.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new ArrayBuffer(3) });
    const plan = await prepareFloorPlanFile(file);
    expect(plan.blob.type).toBe("image/webp");
    expect(plan.naturalW).toBe(1600);
    expect(plan.naturalH).toBe(3200);
    expect(pdf.render).toHaveBeenCalledOnce();
    expect(pdf.destroy).toHaveBeenCalledOnce();
  });
  it("releases decoded image memory even if compression fails", async () => {
    failEncoding = true;
    await expect(prepareFloorPlanFile(new File(["jpg"], "photo.jpg"))).rejects.toThrow("compression failed");
    expect(bitmap.close).toHaveBeenCalledOnce();
  });
  it("rejects oversized source files before decoding", async () => {
    const file = new File(["jpg"], "large.jpg");
    Object.defineProperty(file, "size", { value: PLAN_MAX_SOURCE_BYTES + 1 });
    await expect(prepareFloorPlanFile(file)).rejects.toThrow("32 MB");
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
});
