import { connection } from "next/server";
import { codeHash, normalizeEmail, validCodeFormat } from "@/lib/accounts";
import { endAccountSession, readAccount, readSaver, sameSite, startAccountSession } from "@/lib/account-session";
import { readSession } from "@/lib/session";
import { linkDrafts, recordEmailConsent, redeemSignInCode } from "@/lib/storage";

// Signs in with the emailed code. Drafts this browser owns are saved to the account.
export async function POST(request: Request) {
  await connection();
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  const body = await request.json().catch(() => null) as { email?: unknown; code?: unknown } | null;
  const email = normalizeEmail(body?.email);
  if (!email || !validCodeFormat(body?.code)) return Response.json({ error: "Enter the 6-digit code from the email." }, { status: 400 });
  try {
    const customerId = await redeemSignInCode(email, codeHash(email, body.code));
    if (!customerId) return Response.json({ error: "That code is not correct or has expired. Request a new one." }, { status: 401 });
    await startAccountSession(customerId);
    // Giving us an address (here, by signing in with it) agrees to our emails, as the terms say.
    await recordEmailConsent(email, "sign_in").catch(error => console.error("[consent] not recorded", error instanceof Error ? error.message : error));
    const session = await readSession();
    const saved = session ? await linkDrafts(session, customerId) : 0;
    return Response.json({ signedIn: true, saved }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[account] sign-in failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Sign-in is unavailable right now. Try again shortly." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  await connection();
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  await endAccountSession();
  return new Response(null, { status: 204 });
}

export async function GET() {
  await connection();
  const account = await readAccount().catch(() => null);
  // savedTo: the address this browser's maps are saved to by email, when it is not signed in.
  const saver = account ? null : await readSaver().catch(() => null);
  return Response.json({ signedIn: !!account, email: account?.email ?? null, savedTo: saver?.email ?? null }, { headers: { "Cache-Control": "no-store" } });
}
