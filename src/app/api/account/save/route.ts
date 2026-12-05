import { connection } from "next/server";
import { clientKey, codeHash, codeLifetimeMinutes, mapSavedEmail, maxCodesPerClientPerHour, maxCodesPerEmailPerHour, newCode, normalizeEmail } from "@/lib/accounts";
import { readAccount, rememberSaver, sameSite } from "@/lib/account-session";
import { sendSignInCode } from "@/lib/email";
import { readSession } from "@/lib/session";
import { ensureCustomer, latestDraft, linkDrafts, recentSignInCodes, recordEmailConsent, storeSignInCode } from "@/lib/storage";

// "Save your map" in the studio: an email address alone. The account for that address is created if it
// does not exist, this browser's maps are saved to it, and the browser keeps saving new maps there. The
// browser is not signed in: seeing the account's maps and orders still needs the emailed code, which the
// confirmation email includes. Limited like sign-in codes (per address and per visitor, per hour).
export async function POST(request: Request) {
  await connection();
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  const body = await request.json().catch(() => null) as { email?: unknown } | null;
  const email = normalizeEmail(body?.email);
  if (!email) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  const headers = { "Cache-Control": "no-store" };
  try {
    const session = await readSession();
    if (!session || !await latestDraft(session)) return Response.json({ error: "Upload a sketch first, then save your map." }, { status: 409 });
    const account = await readAccount().catch(() => null);
    if (account) {
      await linkDrafts(session, account.id);
      return Response.json({ savedTo: account.email, signedIn: true }, { headers });
    }
    const client = clientKey(request);
    const recent = await recentSignInCodes(email, client, new Date(Date.now() - 3600_000));
    if (recent.byEmail >= maxCodesPerEmailPerHour || recent.byClient >= maxCodesPerClientPerHour)
      return Response.json({ error: "Too many attempts. Try again in an hour." }, { status: 429 });
    const customerId = await ensureCustomer(email);
    // Giving us an address to save a map agrees to our emails, as the terms say.
    await recordEmailConsent(email, "saved_map").catch(error => console.error("[consent] not recorded", error instanceof Error ? error.message : error));
    await linkDrafts(session, customerId);
    await rememberSaver(customerId);
    const code = newCode();
    await storeSignInCode(email, client, codeHash(email, code), new Date(Date.now() + codeLifetimeMinutes * 60_000));
    const emailed = await sendSignInCode(email, mapSavedEmail(code, email, process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, "")))
      .then(() => true, error => { console.error("[account] map-saved email not sent", error instanceof Error ? error.message : error); return false; });
    return Response.json({ savedTo: email, signedIn: false, emailed }, { headers });
  } catch (error) {
    console.error("[account] save by email failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Your map could not be saved right now. Try again shortly." }, { status: 503 });
  }
}
