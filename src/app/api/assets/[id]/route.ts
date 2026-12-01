import { downloadName, isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { draftFailure, NotFound, ownedAsset, readObject } from "@/lib/storage";

// Streams a private draft image to the session that owns it.
export async function GET(request: Request, ctx: RouteContext<"/api/assets/[id]">) {
  const { id } = await ctx.params;
  try {
    const session = await readSession();
    if (!session || !isUuid(id)) throw new NotFound();
    const asset = await ownedAsset(session, id);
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
