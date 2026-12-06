import { downloadName, isUuid } from "@/lib/draft";
import { bannerCopy, proofCopy } from "@/lib/map-images";
import { jpegSize } from "@/lib/proof";
import { readSession } from "@/lib/session";
import { readAccount } from "@/lib/account-session";
import { customerAsset, draftFailure, NotFound, ownedAsset, readObject } from "@/lib/storage";

// Streams a private draft image to the browser that owns it, or to the signed-in customer who saved it.
// Finished maps (role "output") only leave as a 1536 px screen copy with the WorldbuilderMaps.com banner
// (shown, saved and downloaded alike: ?download only names the file), except ?proof: an unmarked
// 900 px copy for the print proof in the order form, which is drawn into a 600 px canvas; and
// ?meta returns the full-resolution size as JSON. The full file is for print buyers only
// (/api/orders/[id]/download). Uploaded sketches are the customer's own and are served as stored.
export async function GET(request: Request, ctx: RouteContext<"/api/assets/[id]">) {
  const { id } = await ctx.params;
  try {
    if (!isUuid(id)) throw new NotFound();
    // The browser that owns the draft, or a signed-in customer who saved or ordered it.
    const session = await readSession();
    const asset = await (session ? ownedAsset(session, id) : Promise.reject(new NotFound())).catch(async error => {
      if (!(error instanceof NotFound)) throw error;
      const account = await readAccount();
      if (!account) throw error;
      return customerAsset(account.id, account.email, id);
    });
    const stored = await readObject(asset.object_key);
    const params = new URL(request.url).searchParams;
    const finished = asset.role === "output";
    if (params.has("meta")) {
      const size = jpegSize(stored);
      return Response.json({ width: size?.width ?? null, height: size?.height ?? null }, { headers: { "Cache-Control": "private, max-age=3600" } });
    }
    const download = params.get("download");
    const bytes = !finished ? stored : params.has("proof") && download === null ? await proofCopy(stored) : await bannerCopy(stored);
    const headers: Record<string, string> = {
      "Content-Type": "image/jpeg",
      // An asset never changes, so the browser may keep its copy.
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    };
    if (download !== null) {
      const suffix = /^v\d{1,3}$/.test(download) ? `${download}-illustrated` : asset.role === "source" ? "original" : "illustrated";
      headers["Content-Disposition"] = `attachment; filename="${downloadName(asset.title, suffix)}"`;
    }
    return new Response(Buffer.from(bytes), { headers });
  } catch (error) {
    return draftFailure(error);
  }
}
