// Resize and compress before upload so opening a plan never requires the original camera photo.

export const PLAN_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";
export const PLAN_MAX_BYTES = 8 * 1024 * 1024;
export const PLAN_MAX_SOURCE_BYTES = 32 * 1024 * 1024;
export const PLAN_MAX_SIDE = 3200;
export const PLAN_TARGET_BYTES = 1024 * 1024;
const PLAN_MAX_PIXELS = 8_000_000;

export interface PreparedPlan {
  blob: Blob;
  fileName: string;
  naturalW: number;
  naturalH: number;
}

function fitDimensions(width: number, height: number) {
  if (width <= 0 || height <= 0 || !Number.isFinite(width * height)) throw new Error("Invalid image dimensions");
  const scale = Math.min(1, PLAN_MAX_SIDE / Math.max(width, height), Math.sqrt(PLAN_MAX_PIXELS / (width * height)));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function compressCanvas(canvas: HTMLCanvasElement): Promise<PreparedPlan> {
  async function encode(quality: number) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    if (!blob) throw new Error("Image compression failed");
    return blob;
  }
  let blob = await encode(0.88);
  if (blob.size > PLAN_TARGET_BYTES) blob = await encode(0.76);
  while (blob.size > PLAN_TARGET_BYTES && Math.max(canvas.width, canvas.height) > 1280) {
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(1, Math.round(canvas.width * 0.8));
    smaller.height = Math.max(1, Math.round(canvas.height * 0.8));
    const ctx = smaller.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
    canvas.width = smaller.width;
    canvas.height = smaller.height;
    canvas.getContext("2d")!.drawImage(smaller, 0, 0);
    smaller.width = smaller.height = 0;
    blob = await encode(0.82);
  }
  const extension = blob.type === "image/webp" ? "webp" : "png";
  return { blob, fileName: `plan.${extension}`, naturalW: canvas.width, naturalH: canvas.height };
}

async function renderPdfFirstPage(file: File): Promise<PreparedPlan> {
  const pdfjs = await import("pdfjs-dist");
  // Worker is served statically from /public (copy of pdfjs-dist@4.10.38's build/pdf.worker.min.mjs) —
  // bundling the .mjs worker through Next's SWC minifier fails. Update the copy when bumping pdfjs-dist.
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const canvas = document.createElement("canvas");
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const desired = fitDimensions(base.width * 4, base.height * 4);
    const scale = desired.width / base.width;
    const viewport = page.getViewport({ scale });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return await compressCanvas(canvas);
  } finally {
    canvas.width = canvas.height = 0;
    await doc.destroy();
  }
}

async function compressImage(file: File): Promise<PreparedPlan> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  try {
    const size = fitDimensions(bitmap.width, bitmap.height);
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const result = await compressCanvas(canvas);
    // Preserve small, efficient originals instead of making them larger or lossy.
    if (size.width === bitmap.width && size.height === bitmap.height && file.size <= result.blob.size) {
      return { blob: file, fileName: file.name, naturalW: bitmap.width, naturalH: bitmap.height };
    }
    return result;
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

export async function prepareFloorPlanFile(file: File): Promise<PreparedPlan> {
  if (file.size > PLAN_MAX_SOURCE_BYTES) throw new Error("File too large. Max 32 MB.");
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  return isPdf ? renderPdfFirstPage(file) : compressImage(file);
}
