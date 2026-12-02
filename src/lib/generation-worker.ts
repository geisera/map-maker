import { copy } from "@/content/copy";
import { isJpeg, maxAssetBytes } from "./draft";
import { jpegSize } from "./proof";
import { moderate } from "./project-intake";
import { completeGeneration, failGeneration, generationRunning, recordRights } from "./storage";

// Runs one illustration job after the request that started it has responded.
// The job is polled while it runs; cancelling it aborts the image request and nothing is stored.

const pollMs = 3000;
// Leaves time for moderation and storage inside the route's 300-second limit.
const imageTimeoutMs = 230000;

export type GenerationJob = {
  id: string; projectId: string; session: string; apiKey: string;
  input: Uint8Array; prompt: string; reviewText: string;
};

class JobFailure extends Error {}

export async function runGeneration(job: GenerationJob) {
  const cancelled = new AbortController();
  const watch = setInterval(() => {
    generationRunning(job.id).then(running => { if (!running) cancelled.abort(); }).catch(() => undefined);
  }, pollMs);
  const stopIfCancelled = () => { if (cancelled.signal.aborted) throw cancelled.signal.reason; };
  try {
    if (!await moderate(job.apiKey, Buffer.from(job.input).toString("base64"), job.reviewText)) throw new JobFailure(copy.rejected);
    stopIfCancelled();
    await recordRights(job.session, job.projectId);

    const request = new FormData();
    request.set("image", new Blob([Buffer.from(job.input)], { type: "image/jpeg" }), "sketch.jpg");
    request.set("model", process.env.OPENAI_IMAGE_MODEL || "gpt-image-2");
    const source = jpegSize(job.input);
    const landscape = source && source.width > source.height;
    const width = landscape ? 1536 : 1024;
    const height = landscape ? 1024 : 1536;
    request.set("size", `${width}x${height}`);
    request.set("quality", "high");
    request.set("output_format", "jpeg");
    request.set("prompt", job.prompt);
    const response = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/images/edits`, {
      method: "POST", headers: { Authorization: `Bearer ${job.apiKey}` }, body: request,
      signal: AbortSignal.any([cancelled.signal, AbortSignal.timeout(imageTimeoutMs)]),
    });
    if (!response.ok) throw new JobFailure(`Image service declined the request (HTTP ${response.status}). Check image model access and quota.`);
    const data = (await response.json()).data?.[0]?.b64_json;
    if (typeof data !== "string") throw new JobFailure(copy.generationFailed);
    stopIfCancelled();
    if (!await moderate(job.apiKey, data, "")) throw new JobFailure(copy.rejected);
    const output = new Uint8Array(Buffer.from(data, "base64"));
    if (!isJpeg(output) || output.length > maxAssetBytes) throw new JobFailure(copy.generationFailed);
    stopIfCancelled();
    const dimensions = jpegSize(output);
    if (!dimensions || dimensions.width !== width || dimensions.height !== height) {
      throw new JobFailure("The illustration did not return in the selected orientation. Please retry.");
    }
    await completeGeneration(job.id, job.projectId, output);
  } catch (error) {
    if (cancelled.signal.aborted) return;
    await failGeneration(job.id, error instanceof JobFailure ? error.message : copy.generationFailed).catch(() => undefined);
  } finally {
    clearInterval(watch);
  }
}
