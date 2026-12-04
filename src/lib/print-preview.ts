import sharp from "sharp";
import { sizes, type ProductKey, type SizeKey } from "../config/catalog.ts";
import { proofTransform, type ProofTransform } from "./proof.ts";

// Previews of a print at 300 dpi without rendering the whole file: a small overview of the printed area,
// and any square of it at full print resolution, resampled exactly as src/lib/print-file.ts does.

export const printDpi = 300;
export const overviewLongEdge = 1200;

// The print transform for a map at a size: the approved proof's own when the size matches, otherwise
// the same rules at that size, with a 300 dpi print area.
export function previewTransform(sourcePx: { width: number; height: number }, product: ProductKey, size: SizeKey, approved?: ProofTransform) {
  if (approved && approved.sourcePx.width === sourcePx.width && approved.sourcePx.height === sourcePx.height
    && Math.min(approved.trimIn.width, approved.trimIn.height) === sizes[size].shortIn) return approved;
  return proofTransform(sourcePx.width, sourcePx.height, product, size,
    { width: sizes[size].shortIn * printDpi, height: sizes[size].longIn * printDpi });
}

// Facts about the enlargement, for the previewer's summary.
export function enlargement(transform: ProofTransform) {
  const sourceWidth = transform.sourcePx.width * transform.crop.width;
  return {
    printPx: transform.printAreaPx,
    sourceDpi: Math.round(sourceWidth / transform.trimIn.width),
    factor: Math.round(transform.printAreaPx.width / sourceWidth * 100) / 100,
  };
}

// The part of the source image under a rectangle of the print area (in print pixels).
export function sourceRegion(transform: ProofTransform, rect: { left: number; top: number; width: number; height: number }) {
  const { sourcePx, crop, printAreaPx } = transform;
  const perPrintX = sourcePx.width * crop.width / printAreaPx.width;
  const perPrintY = sourcePx.height * crop.height / printAreaPx.height;
  const x0 = crop.x * sourcePx.width + rect.left * perPrintX, y0 = crop.y * sourcePx.height + rect.top * perPrintY;
  const x1 = x0 + rect.width * perPrintX, y1 = y0 + rect.height * perPrintY;
  const left = Math.max(0, Math.floor(x0)), top = Math.max(0, Math.floor(y0));
  return { left, top, width: Math.min(sourcePx.width, Math.ceil(x1)) - left, height: Math.min(sourcePx.height, Math.ceil(y1)) - top };
}

// A square of the print, `inches` wide, centred on (x, y) as fractions of the print, at 300 dpi.
export function cropRect(transform: ProofTransform, x: number, y: number, inches: number) {
  const { printAreaPx } = transform;
  const side = Math.min(Math.round(inches * printDpi), printAreaPx.width, printAreaPx.height);
  const clamp = (value: number, max: number) => Math.min(Math.max(0, Math.round(value)), max);
  return {
    left: clamp(x * printAreaPx.width - side / 2, printAreaPx.width - side),
    top: clamp(y * printAreaPx.height - side / 2, printAreaPx.height - side),
    width: side, height: side,
  };
}

export async function renderPrintCrop(source: Uint8Array, transform: ProofTransform, x: number, y: number, inches: number) {
  const rect = cropRect(transform, x, y, inches);
  const region = sourceRegion(transform, rect);
  const bytes = await sharp(source, { limitInputPixels: false }).autoOrient().extract(region)
    .resize(rect.width, rect.height, { fit: "fill", kernel: "lanczos3" })
    .toColourspace("srgb").jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
  return { bytes: new Uint8Array(bytes), rect };
}

export async function renderPrintOverview(source: Uint8Array, transform: ProofTransform) {
  const region = sourceRegion(transform, { left: 0, top: 0, ...transform.printAreaPx });
  const landscape = transform.printAreaPx.width >= transform.printAreaPx.height;
  const bytes = await sharp(source, { limitInputPixels: false }).autoOrient().extract(region)
    .resize(landscape ? overviewLongEdge : undefined, landscape ? undefined : overviewLongEdge, { kernel: "lanczos3" })
    .toColourspace("srgb").jpeg({ quality: 85 }).toBuffer();
  return new Uint8Array(bytes);
}
