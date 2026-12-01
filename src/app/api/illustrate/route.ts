import { reserveGeneration } from "@/lib/generation-limit";
import { normalizeStyle, treatments } from "@/config/styles";
import { moderate, recordRights } from "@/lib/project-intake";
import { copy } from "@/content/copy";
export const maxDuration = 300;

export async function POST(request: Request) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return Response.json({error: "AI illustration needs a server OpenAI API key. The local sketch preview is available."}, {status: 503});
  const form = await request.formData().catch(() => null);
  const image = form?.get("image");
  const style = normalizeStyle(form?.get("style"));
  if (form?.get("rights") !== "confirmed") return Response.json({error:copy.rightsRequired},{status:400});
  if (!(image instanceof Blob) || image.type !== "image/jpeg" || !image.size || image.size > 4_000_000 || typeof style !== "string" || !Object.hasOwn(treatments, style))
    return Response.json({error: "Choose a valid sketch and map style."}, {status: 400});
  const mode = form?.get("mode") ?? "sketch";
  const directions = form?.get("directions") ?? "";
  if (typeof directions !== "string" || directions.length > 800)
    return Response.json({error: "Keep illustration directions under 801 characters."}, {status: 400});
  if ((mode !== "sketch" && mode !== "edit") || (mode === "edit" && !directions.trim()))
    return Response.json({error: "Enter instructions for the map edit."}, {status: 400});

  const edit = new FormData();
  edit.set("image", image, "sketch.jpg");
  edit.set("model", process.env.OPENAI_IMAGE_MODEL || "gpt-image-2");
  edit.set("quality", "high");
  edit.set("output_format", "jpeg");
  edit.set("prompt", mode === "edit"
    ? `Edit this finished fantasy map. Apply only the requested changes. Preserve its framing, illustration style, layout, and all geography and labels that are unaffected by the edit. Requested changes: ${directions}`
    : `Redraw this specific sketch as a finished illustrated fantasy atlas plate. Orient the lettering upright. Remove the table, page edges, shadows and camera perspective. Preserve every shoreline silhouette, road connection, settlement and mountain position relative to the upright drawing. Transcribe legible names exactly beside their features. Use only names or titles supplied in the sketch or the illustration directions. Give the main peak sculptural relief, develop existing woods and settlements into miniature illustrations and keep labels clear. Use a balanced border around the entire map. ${treatments[style as keyof typeof treatments]} Additional art direction: ${directions}`);
  try {
    const encoded = Buffer.from(await image.arrayBuffer());
    if (encoded.length < 3 || encoded.readUIntBE(0, 3) !== 0xffd8ff) return Response.json({error:copy.invalid},{status:400});
    const allowed = await reserveGeneration(request).catch(() => null);
    if (allowed === null) return Response.json({error: "Generation limits are temporarily unavailable. Try again later."}, {status: 503});
    if (!allowed) return Response.json({error: "The daily illustration limit has been reached. Try again after midnight UTC."}, {status: 429});
    const accepted = await moderate(key, encoded.toString("base64"), directions);
    if (!accepted) return Response.json({error:copy.rejected},{status:422});
    const projectId = await recordRights(style);
    const response = await fetch("https://api.openai.com/v1/images/edits", {method: "POST", headers: {Authorization: `Bearer ${key}`}, body: edit, signal: AbortSignal.timeout(280000)});
    if (!response.ok) return Response.json({error: `Image service declined the request (HTTP ${response.status}). Check image model access and quota.`}, {status: 502});
    const data = (await response.json()).data?.[0]?.b64_json;
    if (!data) throw new Error();
    if (!await moderate(key, data, "")) return Response.json({error:copy.rejected},{status:422});
    return new Response(Buffer.from(data, "base64"), {headers: {"Content-Type":"image/jpeg", "Cache-Control":"no-store","X-Map-Project":projectId}});
  } catch {
    return Response.json({error: "The illustration service did not finish. Your sketch is still available."}, {status: 502});
  }
}
