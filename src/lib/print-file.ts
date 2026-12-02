import { createHash } from "node:crypto";
import sharp from "sharp";
import type { ProofTransform } from "./proof.ts";

// Renders the print-ready file for an approved proof: the stored illustration, cropped exactly as the
// proof showed it and resized to Prodigi's print area with Lanczos resampling, as a 300 dpi sRGB JPEG.
// TODO(verify): a dedicated AI upscaler would keep more detail than resampling at large sizes.

export class PrintFileMismatch extends Error {}

export async function renderPrintFile(source: Uint8Array, expectedSha256: string, transform: ProofTransform) {
  if (createHash("sha256").update(source).digest("hex") !== expectedSha256)
    throw new PrintFileMismatch("The stored illustration no longer matches the approved proof.");
  const image = sharp(source, { limitInputPixels: false });
  const meta = await image.metadata();
  const width = meta.autoOrient?.width ?? meta.width ?? 0;
  const height = meta.autoOrient?.height ?? meta.height ?? 0;
  if (width !== transform.sourcePx.width || height !== transform.sourcePx.height)
    throw new PrintFileMismatch("The stored illustration has a different size from the approved proof.");
  const left = Math.round(transform.crop.x * width);
  const top = Math.round(transform.crop.y * height);
  const region = {
    left, top,
    width: Math.min(width - left, Math.max(1, Math.round(transform.crop.width * width))),
    height: Math.min(height - top, Math.max(1, Math.round(transform.crop.height * height))),
  };
  const bytes = await sharp(source, { limitInputPixels: false })
    .autoOrient()
    .extract(region)
    .resize(transform.printAreaPx.width, transform.printAreaPx.height, { fit: "fill", kernel: "lanczos3" })
    .toColourspace("srgb")
    .withMetadata({ density: 300 })
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4", mozjpeg: true })
    .toBuffer();
  return { bytes: new Uint8Array(bytes), md5: createHash("md5").update(bytes).digest("hex"), region };
}
