import type { Draft, DraftSettings, GenerationState, Personalization } from "./draft";
import { maxAssetBytes } from "./draft";

// Browser-side calls to the draft API. All images stay private behind /api/assets.

async function send<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, { cache: "no-store", ...init });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Object.assign(new Error(body.error || "The request did not finish."), { status: response.status, body });
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const assetUrl = (id: string) => `/api/assets/${id}`;
export const downloadUrl = (id: string, suffix: string) => `/api/assets/${id}?download=${encodeURIComponent(suffix)}`;

export async function encodeJpeg(canvas: HTMLCanvasElement) {
  for (const quality of [0.9, 0.8, 0.7, 0.6]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) break;
    if (blob.size <= maxAssetBytes) return blob;
  }
  throw new Error("Could not prepare this image. Try a smaller photo.");
}

// The saved source keeps the full framing range of the editor: longest side at most 2048 px.
export function prepareSource(photo: ImageBitmap) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 2048 / Math.max(photo.width, photo.height));
  canvas.width = Math.max(1, Math.round(photo.width * scale));
  canvas.height = Math.max(1, Math.round(photo.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare this image.");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(photo, 0, 0, canvas.width, canvas.height);
  return encodeJpeg(canvas);
}

// Whether a new map may be started: an account keeps at most a few maps at once (see maxActiveMaps).
export async function mapAllowance(): Promise<{ allowed: boolean; error?: string }> {
  try { return await send<{ allowed: boolean; error?: string }>("/api/projects/allowance"); }
  catch { return { allowed: true }; }
}

// Today's illustrations for this visitor (see illustrationsPerVisitorPerDay), or null if unknown.
// limit and remaining are null for an account with no limit (set in the admin).
export type IllustrationAllowance = { used: number; limit: number | null; remaining: number | null; unlimited?: boolean; resetsAt: string };
export async function illustrationAllowance(): Promise<IllustrationAllowance | null> {
  try { return await send<IllustrationAllowance>("/api/illustrations/allowance"); }
  catch { return null; }
}

export async function fetchDraft() {
  return (await send<{ draft: Draft | null }>("/api/projects")).draft;
}

export async function fetchSource(draft: Draft) {
  const response = await fetch(assetUrl(draft.sourceAssetId), { cache: "no-store" });
  if (!response.ok) throw new Error("Your saved sketch could not be opened.");
  return response.blob();
}

export async function createDraft(source: Blob, title: string, style: string, settings: DraftSettings) {
  const body = new FormData();
  body.set("source", source, "source.jpg");
  body.set("title", title);
  body.set("style", style);
  body.set("settings", JSON.stringify(settings));
  return (await send<{ draft: Draft }>("/api/projects", { method: "POST", body })).draft;
}

// Identifies this page's saves. seq grows with every save, so the server can apply them in order even when
// one is still in flight as the page closes and sends its newest change.
export type DraftWriter = { id: string; seq: number };
export function draftWriter(): DraftWriter {
  // randomUUID needs a secure context; getRandomValues works on plain-http development hosts too.
  if (typeof crypto.randomUUID === "function") return { id: crypto.randomUUID(), seq: 0 };
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return { id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`, seq: 0 };
}

export async function saveDraft(id: string, revision: number, style: string, settings: DraftSettings, writer: DraftWriter) {
  return (await send<{ draft: Draft }>(`/api/projects/${id}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision, style, settings, writer: writer.id, seq: ++writer.seq }),
  })).draft;
}

// Fire-and-forget save while the page is closing. The browser finishes the request after unload.
export function saveDraftOnExit(id: string, revision: number, style: string, settings: DraftSettings, writer: DraftWriter) {
  void fetch(`/api/projects/${id}`, {
    method: "PATCH", keepalive: true, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision, style, settings, writer: writer.id, seq: ++writer.seq }),
  }).catch(() => undefined);
}

// Starts a background illustration job.
export async function requestIllustration(request: {
  projectId: string; style: string; directions: string; rights: boolean;
  mode: "sketch" | "edit"; image?: Blob; versionId?: string; personalization?: Personalization;
}) {
  const body = new FormData();
  body.set("projectId", request.projectId);
  body.set("style", request.style);
  body.set("mode", request.mode);
  body.set("rights", request.rights ? "confirmed" : "");
  body.set("directions", request.directions.trim());
  if (request.personalization) {
    body.set("title", request.personalization.title);
    body.set("subtitle", request.personalization.subtitle);
  }
  if (request.image) body.set("image", request.image, "sketch.jpg");
  if (request.versionId) body.set("versionId", request.versionId);
  return (await send<{ generation: GenerationState }>("/api/generations", { method: "POST", body })).generation;
}

export async function fetchGeneration(id: string) {
  return (await send<{ generation: GenerationState }>(`/api/generations/${id}`)).generation;
}

export async function cancelIllustration(id: string) {
  return (await send<{ generation: GenerationState }>(`/api/generations/${id}/cancel`, { method: "POST" })).generation;
}

export function reviewLabels(versionId: string, labelsReviewed: boolean) {
  return send<void>(`/api/versions/${versionId}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ labelsReviewed }),
  });
}
