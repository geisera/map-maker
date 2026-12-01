import { isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { draftFailure, NotFound, setLabelsReviewed } from "@/lib/storage";

// Records the customer's place-name review for one illustration version.
export async function PATCH(request: Request, ctx: RouteContext<"/api/generations/[id]">) {
  const { id } = await ctx.params;
  const body = await request.json().catch(() => null);
  if (!isUuid(id) || typeof body?.labelsReviewed !== "boolean")
    return Response.json({ error: "Choose a valid illustration version." }, { status: 400 });
  try {
    const session = await readSession();
    if (!session) throw new NotFound();
    await setLabelsReviewed(session, id, body.labelsReviewed);
    return new Response(null, { status: 204 });
  } catch (error) {
    return draftFailure(error);
  }
}
