import sharp from "sharp";
import { digitalFile } from "../config/digital.ts";
import { sendOrderEmail } from "./email.ts";
import { downloadPngKey, fulfilmentOrder, hasPrintObject, readObject, recordOrderEvent, signedAssetUrl, signedDownloadUrl, storeDownloadPng } from "./storage.ts";

// Delivering a digital file: once paid, the order page and account offer the full-resolution JPEG and
// PNG, and the customer gets an email with the order link. Downloads go through short-lived storage
// links, as the files are larger than a function response may carry.

export async function deliverDigitalOrder(orderId: string) {
  try {
    const order = await fulfilmentOrder(orderId);
    await sendOrderEmail("digital", {
      id: order.id, reference: order.merchant_reference, to: order.customer?.email ?? null, name: order.customer?.name ?? null,
      totalCents: order.total_cents + (order.tax_cents ?? 0), currency: order.currency, description: "the high-resolution digital file of your map",
    });
    await recordOrderEvent(orderId, "delivered", { formats: ["jpg", "png"] });
  } catch (error) {
    console.error(`[digital] delivery email for ${orderId} not recorded`, error instanceof Error ? error.message : error);
  }
}

export type DownloadFormat = "jpg" | "png";

// A link to the order's map in the format asked for, valid for five minutes. The PNG is made from the
// original once and kept.
export async function downloadLink(asset: { object_key: string; sha256: string }, format: DownloadFormat, fileName: string) {
  if (format === "jpg") return signedAssetUrl(asset.object_key, 300, `${fileName}.jpg`);
  const key = downloadPngKey(asset.sha256);
  if (!await hasPrintObject(key)) {
    const png = await sharp(await readObject(asset.object_key), { limitInputPixels: false }).toColourspace("srgb").png({ compressionLevel: 9, effort: 4 }).toBuffer();
    await storeDownloadPng(key, new Uint8Array(png));
  }
  return signedDownloadUrl(key, 300, `${fileName}.png`);
}

export const digitalLabel = `${digitalFile.label}: full-resolution JPEG + PNG`;
