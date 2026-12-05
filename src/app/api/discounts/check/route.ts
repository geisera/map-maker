import { connection } from "next/server";
import { clientKey } from "@/lib/accounts";
import { sameSite } from "@/lib/account-session";
import { commerceConfig, CommerceUnavailable } from "@/lib/commerce";
import { checkCode, normalizeCode } from "@/lib/discounts";
import { countDiscountCheck } from "@/lib/storage";

// Checks a discount code typed in the studio's order form, so it can say whether the code will apply at
// checkout. Ten checks per visitor an hour, to slow down guessing.
const maxChecksPerHour = 10;

export async function POST(request: Request) {
  await connection();
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  const body = await request.json().catch(() => null) as { code?: unknown } | null;
  const code = normalizeCode(body?.code);
  try {
    const config = commerceConfig();
    if (await countDiscountCheck(clientKey(request), new Date(Date.now() - 3600_000)) >= maxChecksPerHour)
      return Response.json({ error: "You've tried several codes in the last hour. Try again later." }, { status: 429 });
    if (!code) return Response.json({ valid: false, message: "That discount code isn't valid. Check the spelling and try again." }, { headers: { "Cache-Control": "no-store" } });
    const check = await checkCode(config, code);
    return Response.json(check.valid ? { valid: true, code: check.code, description: check.description } : { valid: false, message: check.message },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CommerceUnavailable) return Response.json({ error: "Ordering is not available right now." }, { status: 503 });
    console.error("[discounts] check failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Discount codes can't be checked right now. Try again shortly." }, { status: 503 });
  }
}
