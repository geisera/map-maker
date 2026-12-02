import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { isUuid } from "@/lib/draft";
import { syncOrder } from "@/lib/fulfilment";
import { cancelAndRefund, releaseOrder } from "@/lib/operations";
import { recordOrderEvent } from "@/lib/storage";

export const maxDuration = 300;

const actions = ["release", "accept_price", "refresh", "cancel_refund"] as const;
type Action = typeof actions[number];

export async function POST(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/actions">) {
  await connection();
  const { id } = await ctx.params;
  try {
    const actor = await requireAdmin(request, { mutation: true });
    const body = await request.json().catch(() => null) as { action?: string } | null;
    const action = actions.find(item => item === body?.action) as Action | undefined;
    if (!isUuid(id) || !action) return Response.json({ error: "Choose an action." }, { status: 400 });
    console.info(`[admin] ${action} ${id}`);
    if (action === "refresh") {
      const status = await syncOrder(id);
      await recordOrderEvent(id, "refreshed", { by: actor, status });
      return Response.json({ ok: true, message: `Refreshed from Prodigi: ${status.replace("_", " ")}.` });
    }
    const result = action === "cancel_refund" ? await cancelAndRefund(id, actor) : await releaseOrder(id, action === "accept_price", actor);
    return Response.json(result, { status: result.ok ? 200 : 409 });
  } catch (error) {
    return adminFailure(error);
  }
}
