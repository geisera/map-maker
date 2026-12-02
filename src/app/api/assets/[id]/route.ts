import { downloadName, isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { readAccount } from "@/lib/account-session";
import { customerAsset, draftFailure, NotFound, ownedAsset, readObject } from "@/lib/storage";

// Streams a private draft image to the browser that owns it, or to the signed-in customer who saved it.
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
    const bytes = await readObject(asset.object_key);
    const headers: Record<string, string> = {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    };
    const download = new URL(request.url).searchParams.get("download");
    if (download !== null) {
      const suffix = /^v\d{1,3}$/.test(download) ? `${download}-illustrated` : asset.role === "source" ? "original" : "illustrated";
      headers["Content-Disposition"] = `attachment; filename="${downloadName(asset.title, suffix)}"`;
    }
    return new Response(Buffer.from(bytes), { headers });
  } catch (error) {
    return draftFailure(error);
  }
}
