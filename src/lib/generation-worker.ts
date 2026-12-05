import { copy } from "@/content/copy";
import sharp from "sharp";
import { isJpeg, maxIllustrationBytes } from "./draft";
import { jpegSize } from "./proof";
import { moderate } from "./project-intake";
import { completeGeneration, failGeneration, generationRunning, recordRights } from "./storage";
import { releaseIllustration } from "./illustration-limit";

// Runs one illustration job after the request that started it has responded.
// The job is polled while it runs; cancelling it aborts the image request and nothing is stored.

const pollMs = 3000;
// Leaves time for moderation and storage inside the route's 300-second limit.
const imageTimeoutMs = 230000;

export type GenerationJob = {
  id: string; projectId: string; session: string; apiKey: string;
  input: Uint8Array; prompt: string; reviewText: string;
  // The day's illustration slot this job holds (see illustration-limit.ts).
  reservation?: string;
};

class JobFailure extends Error {}

// Illustration sizes, best first. Every print is 2:3, so the map is generated at 3:2 (or 2:3 for a
// portrait sketch) and nothing is cropped. gpt-image-2 takes any WIDTHxHEIGHT in multiples of 16 with
// the long edge under 3840 px and a total pixel budget; 3504 × 2336 (8.2 MP) is the largest 3:2 size
// within those limits, about 146 dpi at 16 × 24 in. If the model refuses it, the job falls back to
// 1536 × 1024 rather than failing.
export const illustrationSizes = [{ long: 3504, short: 2336 }, { long: 1536, short: 1024 }] as const;
const outputCompression = 92;

// Moderation only needs to see the picture, not every pixel: a 1536 px copy is sent.
async function moderationCopy(jpeg: Uint8Array) {
  const small = await sharp(jpeg).resize(1536, 1536, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return small.toString("base64");
}

export async function runGeneration(job: GenerationJob) {
  const cancelled = new AbortController();
  const watch = setInterval(() => {
    generationRunning(job.id).then(running => { if (!running) cancelled.abort(); }).catch(() => undefined);
  }, pollMs);
  const stopIfCancelled = () => { if (cancelled.signal.aborted) throw cancelled.signal.reason; };
  // Whether the image service may have charged: from sending the image request, unless it answered
  // with an error. A job that ends before that hands its daily slot back.
  let charged = false;
  try {
    if (!await moderate(job.apiKey, Buffer.from(job.input).toString("base64"), job.reviewText)) throw new JobFailure(copy.rejected);
    stopIfCancelled();
    await recordRights(job.session, job.projectId);

    const source = jpegSize(job.input);
    const landscape = !!source && source.width > source.height;
    const started = Date.now();
    let response: Response | null = null, width = 0, height = 0;
    for (const [index, size] of illustrationSizes.entries()) {
      width = landscape ? size.long : size.short;
      height = landscape ? size.short : size.long;
      const request = new FormData();
      request.set("image", new Blob([Buffer.from(job.input)], { type: "image/jpeg" }), "sketch.jpg");
      request.set("model", process.env.OPENAI_IMAGE_MODEL || "gpt-image-2");
      request.set("size", `${width}x${height}`);
      request.set("quality", "high");
      request.set("output_format", "jpeg");
      request.set("output_compression", String(outputCompression));
      request.set("prompt", job.prompt);
      charged = true;
      response = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/images/edits`, {
        method: "POST", headers: { Authorization: `Bearer ${job.apiKey}` }, body: request,
        signal: AbortSignal.any([cancelled.signal, AbortSignal.timeout(Math.max(1000, imageTimeoutMs - (Date.now() - started)))]),
      });
      // A size the model refuses comes back as 400; try the next size. Anything else is final.
      if (!response.ok) charged = false;
      if (response.status !== 400 || index === illustrationSizes.length - 1) break;
      const reason = await response.text().catch(() => "");
      console.warn(`[generation] ${width}x${height} refused, trying a smaller size: ${reason.slice(0, 300)}`);
      stopIfCancelled();
    }
    if (!response?.ok) throw new JobFailure(`Image service declined the request (HTTP ${response?.status}). Check image model access and quota.`);
    const data = (await response.json()).data?.[0]?.b64_json;
    if (typeof data !== "string") throw new JobFailure(copy.generationFailed);
    stopIfCancelled();
    const output = new Uint8Array(Buffer.from(data, "base64"));
    if (!isJpeg(output) || output.length > maxIllustrationBytes) throw new JobFailure(copy.generationFailed);
    if (!await moderate(job.apiKey, await moderationCopy(output), "")) throw new JobFailure(copy.rejected);
    stopIfCancelled();
    const dimensions = jpegSize(output);
    if (!dimensions || dimensions.width !== width || dimensions.height !== height) {
      throw new JobFailure("The illustration did not return in the selected orientation. Please retry.");
    }
    await completeGeneration(job.id, job.projectId, output);
  } catch (error) {
    if (!charged && job.reservation) await releaseIllustration(job.reservation).catch(() => undefined);
    if (cancelled.signal.aborted) return;
    await failGeneration(job.id, error instanceof JobFailure ? error.message : copy.generationFailed).catch(() => undefined);
  } finally {
    clearInterval(watch);
  }
}
