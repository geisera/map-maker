import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { renderPackingSlip } from "@/lib/packing-slip";

// A sample packing slip, to check the design without an order. ?product=canvas shows the canvas version.
export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const canvas = new URL(request.url).searchParams.get("product") === "canvas";
    const bytes = await renderPackingSlip({
      reference: "MMA-0123456789AB", printedOn: new Date(), title: "The Kingdom of Emberfall", subtitle: "From the Ashen Coast to the Thornwood",
      styleName: "Loremaster’s Ink", product: canvas ? "canvas" : "poster", productLabel: canvas ? "Stretched canvas" : "Fine art poster",
      sizeLabel: "16 × 24 in", optionName: canvas ? "Canvas edges" : null, optionLabel: canvas ? "Mirrored image" : null, copies: 1, edition: 1,
      thumbnail: new Uint8Array(await readFile(join(process.cwd(), "public", "showcase", "emberfall-illustration.webp"))),
      appUrl: process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, "") || new URL(request.url).origin,
    });
    return new Response(Buffer.from(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
