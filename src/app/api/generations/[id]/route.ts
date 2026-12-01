import { isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { draftFailure, generationState, NotFound } from "@/lib/storage";

// Reports an illustration job's status, with the new version once it has succeeded.
export async function GET(_request: Request, ctx: RouteContext<"/api/generations/[id]">) {
  const { id } = await ctx.params;
  try {
    const session = await readSession();
    if (!session || !isUuid(id)) throw new NotFound();
    return Response.json({ generation: await generationState(session, id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return draftFailure(error);
  }
}
