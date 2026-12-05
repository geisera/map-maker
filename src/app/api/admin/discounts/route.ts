import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { commerceConfig, CommerceUnavailable } from "@/lib/commerce";
import { CodeTaken, createCode, listCodes, parseNewCode } from "@/lib/discounts";

// Discount codes (Stripe promotion codes): the list, and creating one.
export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    return Response.json({ codes: await listCodes(commerceConfig()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  await connection();
  try {
    const actor = await requireAdmin(request, { mutation: true });
    const parsed = parseNewCode(await request.json().catch(() => null) as Record<string, unknown> | null);
    if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });
    const code = await createCode(commerceConfig(), parsed);
    console.info(`[admin] ${actor} created discount code ${code.code}`);
    return Response.json({ code }, { status: 201 });
  } catch (error) {
    if (error instanceof CodeTaken) return Response.json({ error: error.message }, { status: 409 });
    return failure(error);
  }
}

function failure(error: unknown) {
  if (error instanceof CommerceUnavailable) return Response.json({ error: "Stripe is not configured (COMMERCE_MODE)." }, { status: 503 });
  return adminFailure(error);
}
