import { connection } from "next/server";
import { sizes, type ProductKey, type SizeKey } from "@/config/catalog";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { isUuid } from "@/lib/draft";
import { enlargement, previewTransform, renderPrintCrop, renderPrintOverview } from "@/lib/print-preview";
import { jpegSize, type ProofTransform } from "@/lib/proof";
import { fulfilmentOrder, NotFound, readObject } from "@/lib/storage";

// How an order's map looks when enlarged to a print, at any of the sizes on sale.
//   ?view=info               JSON: sizes, the order's size, and the enlargement at ?size=
//   ?view=overview&size=     the printed area, 1200 px on its long edge
//   ?view=crop&size=&x=&y=&inches=   a square of the print at 300 dpi, centred on (x, y) in 0–1
// The approved map is kept in memory briefly, so moving around the print stays quick.
const recent = new Map<string, { at: number; bytes: Uint8Array }>();
async function mapBytes(key: string) {
  const hit = recent.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.bytes;
  const bytes = await readObject(key);
  recent.set(key, { at: Date.now(), bytes });
  for (const [entry] of [...recent].slice(0, Math.max(0, recent.size - 3))) recent.delete(entry);
  return bytes;
}

export async function GET(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/print-preview">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request);
    if (!isUuid(id)) throw new NotFound();
    const order = await fulfilmentOrder(id);
    const asset = order.map_proofs.map_versions?.map_assets;
    if (!asset) throw new NotFound();
    const params = new URL(request.url).searchParams;
    const size = (params.get("size") && params.get("size")! in sizes ? params.get("size") : order.map_proofs.size) as SizeKey;
    const source = await mapBytes(asset.object_key);
    const dimensions = jpegSize(source);
    if (!dimensions) throw new Error("The approved map could not be read.");
    const transform = previewTransform(dimensions, order.map_proofs.product as ProductKey, size, order.map_proofs.transform as ProofTransform);
    const view = params.get("view") ?? "info";
    const image = (bytes: Uint8Array) => new Response(Buffer.from(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300" } });

    if (view === "overview") return image(await renderPrintOverview(source, transform));
    if (view === "crop") {
      const number = (name: string, fallback: number, min: number, max: number) => {
        const value = Number(params.get(name));
        return Number.isFinite(value) && params.get(name) !== null ? Math.min(max, Math.max(min, value)) : fallback;
      };
      const crop = await renderPrintCrop(source, transform, number("x", 0.5, 0, 1), number("y", 0.5, 0, 1), number("inches", 3, 1, 6));
      return image(crop.bytes);
    }
    return Response.json({
      reference: order.merchant_reference, orderSize: order.map_proofs.size, size,
      sizes: Object.entries(sizes).map(([key, value]) => ({ key, label: value.label })),
      sourcePx: transform.sourcePx, trimIn: transform.trimIn, ...enlargement(transform),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof NotFound) return Response.json({ error: "Order not found." }, { status: 404 });
    return adminFailure(error);
  }
}
