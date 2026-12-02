// Product-specific proof transform: how a finished map fills a print, and what the trim takes away.
import { products, sizes, type ProductKey, type SizeKey } from "../config/catalog.ts";

export type ProofTransform = {
  sizing: "fillPrintArea";
  orientation: "landscape" | "portrait";
  // Part of the image that is printed, as fractions of its width and height.
  crop: { x: number; y: number; width: number; height: number };
  trimIn: { width: number; height: number };
  bleedIn: number;
  safeIn: number;
  printAreaPx: { width: number; height: number };
  sourcePx: { width: number; height: number };
  // Resolution of the source image at the trimmed print size, before any upscaling.
  effectiveDpi: number;
};

// printArea is Prodigi's recommended pixel size for the SKU, in its portrait orientation.
export function proofTransform(sourceWidth: number, sourceHeight: number, product: ProductKey, size: SizeKey,
  printArea: { width: number; height: number }): ProofTransform {
  if (!(sourceWidth > 0 && sourceHeight > 0)) throw new Error("Invalid image size");
  const orientation = sourceWidth >= sourceHeight ? "landscape" : "portrait";
  const { shortIn, longIn } = sizes[size];
  const trimIn = orientation === "landscape" ? { width: longIn, height: shortIn } : { width: shortIn, height: longIn };
  const areaShort = Math.min(printArea.width, printArea.height);
  const areaLong = Math.max(printArea.width, printArea.height);
  const printAreaPx = orientation === "landscape" ? { width: areaLong, height: areaShort } : { width: areaShort, height: areaLong };

  // Cover the print area, centred: crop whichever dimension is proportionally longer.
  const target = trimIn.width / trimIn.height;
  const source = sourceWidth / sourceHeight;
  const crop = source > target
    ? { x: (1 - target / source) / 2, y: 0, width: target / source, height: 1 }
    : { x: 0, y: (1 - source / target) / 2, width: 1, height: source / target };
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  const { bleedIn, safeIn } = products[product];
  return {
    sizing: "fillPrintArea", orientation,
    crop: { x: round(crop.x), y: round(crop.y), width: round(crop.width), height: round(crop.height) },
    trimIn, bleedIn, safeIn, printAreaPx,
    sourcePx: { width: sourceWidth, height: sourceHeight },
    effectiveDpi: Math.floor(sourceWidth * crop.width / trimIn.width),
  };
}

// Reads width and height from a baseline or progressive JPEG's start-of-frame marker.
export function jpegSize(bytes: Uint8Array) {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset++; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[offset + 5] << 8) | bytes[offset + 6], width: (bytes[offset + 7] << 8) | bytes[offset + 8] };
    }
    offset += 2 + length;
  }
  return null;
}
