import { normalizeStyle, treatments } from "@/config/styles";
import { copy } from "@/content/copy";
import { isJpeg, maxAssetBytes, parseSettings, parseTitle } from "@/lib/draft";
import { ensureSession, readSession } from "@/lib/session";
import { mapAllowance } from "@/lib/map-limit";
import { createDraft, draftFailure, latestDraft, linkProject } from "@/lib/storage";

const noStore = { "Cache-Control": "no-store" };

// Restores the most recent draft owned by this browser session.
export async function GET() {
  const session = await readSession();
  if (!session) return Response.json({ draft: null }, { headers: noStore });
  try {
    return Response.json({ draft: await latestDraft(session) }, { headers: noStore });
  } catch (error) {
    return draftFailure(error);
  }
}

// Starts a draft from a prepared source image (JPEG, longest side at most 2048 px).
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const source = form?.get("source");
  const style = normalizeStyle(form?.get("style"));
  let settings: unknown = null;
  try { settings = JSON.parse(String(form?.get("settings") ?? "")); } catch {}
  const parsed = parseSettings(settings);
  if (!(source instanceof Blob) || source.type !== "image/jpeg" || !source.size || source.size > maxAssetBytes)
    return Response.json({ error: copy.invalid }, { status: 400 });
  if (typeof style !== "string" || !Object.hasOwn(treatments, style) || !parsed)
    return Response.json({ error: "Choose a valid map style and framing." }, { status: 400 });
  const bytes = new Uint8Array(await source.arrayBuffer());
  if (!isJpeg(bytes)) return Response.json({ error: copy.invalid }, { status: 400 });
  try {
    // A signed-in customer's new draft is saved to their account straight away, as is one made in a
    // browser that saved a map by email; such an account keeps at most maxActiveMaps maps at once.
    const allowance = await mapAllowance();
    if (!allowance.allowed) return Response.json({ error: allowance.error, code: "map_limit" }, { status: 409, headers: noStore });
    const session = await ensureSession();
    const draft = await createDraft(session, parseTitle(form?.get("title")), style, parsed, bytes);
    const account = allowance.account;
    if (account) await linkProject(draft.id, account.id).catch(() => undefined);
    return Response.json({ draft }, { status: 201, headers: noStore });
  } catch (error) {
    return draftFailure(error);
  }
}
