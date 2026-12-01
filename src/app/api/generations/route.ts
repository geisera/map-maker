import { after } from "next/server";
import { reserveGeneration } from "@/lib/generation-limit";
import { normalizeStyle, treatments } from "@/config/styles";
import { copy } from "@/content/copy";
import { isJpeg, isUuid, maxAssetBytes, parsePersonalization, type Personalization } from "@/lib/draft";
import { illustrationPrompt, reviewText } from "@/lib/prompt";
import { readSession } from "@/lib/session";
import { draftFailure, failGeneration, NotFound, ownedDraft, startGeneration, versionAsset } from "@/lib/storage";
import { runGeneration } from "@/lib/generation-worker";

// The job runs in after(), so the whole route keeps the platform's longest duration.
export const maxDuration = 300;

// Starts an illustration job and responds immediately. Poll GET /api/generations/[id] for the result.
export async function POST(request: Request) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return Response.json({error: "AI illustration needs a server OpenAI API key. The local sketch preview is available."}, {status: 503});
  const form = await request.formData().catch(() => null);
  const image = form?.get("image");
  const style = normalizeStyle(form?.get("style"));
  const projectId = form?.get("projectId");
  const versionId = form?.get("versionId");
  if (form?.get("rights") !== "confirmed") return Response.json({error: copy.rightsRequired}, {status: 400});
  if (typeof style !== "string" || !Object.hasOwn(treatments, style) || !isUuid(projectId))
    return Response.json({error: "Choose a valid sketch and map style."}, {status: 400});
  const mode = form?.get("mode") ?? "sketch";
  const directions = form?.get("directions") ?? "";
  if (typeof directions !== "string" || directions.length > 800)
    return Response.json({error: "Keep illustration directions under 801 characters."}, {status: 400});
  if ((mode !== "sketch" && mode !== "edit") || (mode === "edit" && (!directions.trim() || !isUuid(versionId))))
    return Response.json({error: "Enter instructions for the map edit."}, {status: 400});
  const submitted = parsePersonalization({title: form?.get("title") ?? "", subtitle: form?.get("subtitle") ?? ""});
  if (!submitted) return Response.json({error: copy.personalizationInvalid}, {status: 400});
  if (mode === "sketch" && (!(image instanceof Blob) || image.type !== "image/jpeg" || !image.size || image.size > maxAssetBytes))
    return Response.json({error: "Choose a valid sketch and map style."}, {status: 400});

  const session = await readSession();
  const mapStyle = style as keyof typeof treatments;
  try {
    if (!session) throw new NotFound();
    await ownedDraft(session, projectId);
    // Edits start from the stored version and keep its lettering; the edit instruction can still change it.
    let input: Uint8Array;
    let personalization: Personalization = submitted;
    if (mode === "edit") {
      const parent = await versionAsset(session, projectId, versionId as string);
      input = parent.bytes;
      personalization = parent.personalization;
    } else {
      input = new Uint8Array(await (image as Blob).arrayBuffer());
    }
    if (!isJpeg(input)) return Response.json({error: copy.invalid}, {status: 400});

    const prompt = illustrationPrompt(mode, mapStyle, directions, personalization);
    const id = await startGeneration(session, projectId, {
      mode, style: mapStyle, directions, personalization, prompt,
      parentVersionId: mode === "edit" ? versionId as string : null,
      input: mode === "sketch" ? input : null,
    });
    // The job is recorded before the quota so that a busy draft does not use up a daily illustration.
    const allowed = await reserveGeneration(request).catch(() => null);
    if (!allowed) {
      const message = allowed === null ? "Generation limits are temporarily unavailable. Try again later." : "The daily illustration limit has been reached. Try again after midnight UTC.";
      await failGeneration(id, message).catch(() => undefined);
      return Response.json({error: message}, {status: allowed === null ? 503 : 429});
    }
    after(() => runGeneration({id, projectId, session, apiKey: key, input, prompt, reviewText: reviewText(mode, directions, personalization)}));
    return Response.json({generation: {id, status: "running", mode, error: null, version: null}}, {status: 202, headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    return draftFailure(error);
  }
}
