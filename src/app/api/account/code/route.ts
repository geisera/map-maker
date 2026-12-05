import { connection } from "next/server";
import { clientKey, codeHash, codeLifetimeMinutes, maxCodesPerClientPerHour, maxCodesPerEmailPerHour, newCode, normalizeEmail, signInEmail } from "@/lib/accounts";
import { sameSite } from "@/lib/account-session";
import { sendSignInCode } from "@/lib/email";
import { recentSignInCodes, storeSignInCode } from "@/lib/storage";

// Sends a six-digit sign-in code. The answer is the same whether or not an account exists for the address.
export async function POST(request: Request) {
  await connection();
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  const body = await request.json().catch(() => null) as { email?: unknown } | null;
  const email = normalizeEmail(body?.email);
  if (!email) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  try {
    const client = clientKey(request);
    const recent = await recentSignInCodes(email, client, new Date(Date.now() - 3600_000));
    if (recent.byEmail >= maxCodesPerEmailPerHour || recent.byClient >= maxCodesPerClientPerHour)
      return Response.json({ error: "Too many codes requested. Try again in an hour." }, { status: 429 });
    const code = newCode();
    await storeSignInCode(email, client, codeHash(email, code), new Date(Date.now() + codeLifetimeMinutes * 60_000));
    await sendSignInCode(email, signInEmail(code, email, process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, "")));
    return Response.json({ sent: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[account] sign-in code not sent", error instanceof Error ? error.message : error);
    return Response.json({ error: "We could not send a code right now. Try again shortly." }, { status: 503 });
  }
}
