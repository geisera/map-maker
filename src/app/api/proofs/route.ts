import { parseSelection } from "@/config/catalog";
import { commerceConfig } from "@/lib/commerce";
import { checkoutFailure } from "@/lib/checkout-errors";
import { isUuid } from "@/lib/draft";
import { verifyProduct } from "@/lib/prodigi";
import { jpegSize, proofTransform } from "@/lib/proof";
import { readSession } from "@/lib/session";
import { approveProof, NotFound, versionAsset } from "@/lib/storage";

// Records the customer's approval of a print proof. The server recomputes the transform from the stored
// image and Prodigi's print area, so the approved proof never depends on what the browser sent.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const selection = parseSelection(body?.selection);
  if (!isUuid(body?.projectId) || !isUuid(body?.versionId) || !selection || body?.approved !== true)
    return Response.json({ error: "Choose a print and approve the proof." }, { status: 400 });
  try {
    const config = commerceConfig();
    const session = await readSession();
    if (!session) throw new NotFound();
    const image = await versionAsset(session, body.projectId, body.versionId);
    const size = jpegSize(image.bytes);
    if (!size) throw new Error("Unreadable image");
    // The proof records the full attribute set Prodigi will receive, including single-value options it fills in.
    const { printArea, attributes } = await verifyProduct(config, selection.sku, selection.size, selection.attributes);
    const transform = proofTransform(size.width, size.height, selection.product, selection.size, printArea);
    const proof = await approveProof(session, body.projectId, body.versionId, {
      product: selection.product, size: selection.size, sku: selection.sku, attributes, transform,
    });
    return Response.json({ proof: { id: proof.id, sku: proof.sku, transform: proof.transform, approvedAt: proof.approved_at } },
      { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
