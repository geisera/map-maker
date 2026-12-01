import { isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { cancelGeneration, draftFailure, NotFound } from "@/lib/storage";

// Cancels a running illustration job. A job that already finished keeps its result.
export async function POST(_request: Request, ctx: RouteContext<"/api/generations/[id]/cancel">) {
  const { id } = await ctx.params;
  try {
    const session = await readSession();
    if (!session || !isUuid(id)) throw new NotFound();
    return Response.json({ generation: await cancelGeneration(session, id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return draftFailure(error);
  }
}
