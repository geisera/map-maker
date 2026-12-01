import { normalizeStyle, treatments } from "@/config/styles";
import { isUuid, parseSettings } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { draftFailure, NotFound, updateDraft } from "@/lib/storage";

// Saves framing, style and directions. The revision guards against overwriting another tab's changes.
export async function PATCH(request: Request, ctx: RouteContext<"/api/projects/[id]">) {
  const { id } = await ctx.params;
  const body = await request.json().catch(() => null);
  const style = normalizeStyle(body?.style);
  const settings = parseSettings(body?.settings);
  const revision = body?.revision;
  if (!isUuid(id) || !Number.isInteger(revision) || revision < 1 || !settings
    || typeof style !== "string" || !Object.hasOwn(treatments, style))
    return Response.json({ error: "Choose a valid map style and framing." }, { status: 400 });
  try {
    const session = await readSession();
    if (!session) throw new NotFound();
    const draft = await updateDraft(session, id, revision, style, settings);
    return Response.json({ draft }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return draftFailure(error);
  }
}
