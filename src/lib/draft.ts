// Pure draft validation shared by the API routes and tests. Keep this module free of imports.

export const maxAssetBytes = 4_000_000;
// Finished illustrations, generated at up to 3504 × 2336 px (see src/lib/generation-worker.ts).
export const maxIllustrationBytes = 20_000_000;
export const framings = ["custom", "square", "portrait", "landscape", "portrait-crop", "landscape-crop"] as const;
export type DraftFraming = typeof framings[number];
export type DraftCrop = { top: number; right: number; bottom: number; left: number };
export type Personalization = { title: string; subtitle: string };
export type DraftSettings = { turns: number; framing: DraftFraming; crop: DraftCrop; directions: string; personalization: Personalization };
export const personalizationLimits = { title: 100, subtitle: 120 } as const;

export type DraftVersion = { id: string; assetId: string; style: string; mode: "sketch" | "edit"; labelsReviewed: boolean; personalization: Personalization };
export type Draft = {
  id: string;
  title: string;
  style: string;
  settings: DraftSettings;
  revision: number;
  rightsConfirmed: boolean;
  sourceAssetId: string;
  versions: DraftVersion[];
  runningGeneration: { id: string; mode: "sketch" | "edit"; startedAt: string } | null;
};

export type GenerationState = {
  id: string;
  status: "running" | "succeeded" | "failed" | "cancelled";
  mode: "sketch" | "edit";
  error: string | null;
  version: DraftVersion | null;
};

export const defaultSettings: DraftSettings = {
  turns: 0, framing: "custom", crop: { top: 0, right: 0, bottom: 0, left: 0 }, directions: "",
  personalization: { title: "", subtitle: "" },
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trim(value: unknown, max: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

export function parseSettings(value: unknown): DraftSettings | null {
  if (!isRecord(value) || !isRecord(value.crop)) return null;
  const { turns, framing, directions } = value;
  if (!Number.isInteger(turns) || (turns as number) < 0 || (turns as number) > 3) return null;
  if (typeof framing !== "string" || !(framings as readonly string[]).includes(framing)) return null;
  if (typeof directions !== "string" || directions.length > 800) return null;
  const lockedCrop = framing === "portrait-crop" || framing === "landscape-crop";
  const max = lockedCrop ? 100 : 90;
  const crop = { top: trim(value.crop.top, max), right: trim(value.crop.right, max), bottom: trim(value.crop.bottom, max), left: trim(value.crop.left, max) };
  if (crop.top === null || crop.right === null || crop.bottom === null || crop.left === null) return null;
  if (lockedCrop ? crop.left + crop.right >= 100 || crop.top + crop.bottom >= 100 : crop.left + crop.right > 95 || crop.top + crop.bottom > 95) return null;
  // Drafts saved before personalization existed have no personalization field.
  const personalization = value.personalization === undefined
    ? { title: "", subtitle: "" } : parsePersonalization(value.personalization);
  if (!personalization) return null;
  return { turns: turns as number, framing: framing as DraftFraming, crop: crop as DraftCrop, directions, personalization };
}

// Single-line lettering for the cartouche. Line breaks and control characters are rejected, not stripped,
// so what the customer sees is exactly what is sent.
function letteringLine(value: unknown, limit: number) {
  return typeof value === "string" && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
}

export function parsePersonalization(value: unknown): Personalization | null {
  if (!isRecord(value)) return null;
  const title = letteringLine(value.title, personalizationLimits.title);
  const subtitle = letteringLine(value.subtitle, personalizationLimits.subtitle);
  return title === null || subtitle === null ? null : { title, subtitle };
}

// Prompt text for the cartouche. Values are JSON-quoted so they read as literal lettering.
export function letteringInstruction({ title, subtitle }: Personalization) {
  const lines = [
    title.trim() && `Letter this exact map title in the cartouche: ${JSON.stringify(title.trim())}.`,
    subtitle.trim() && `Letter this exact line beneath the title, smaller: ${JSON.stringify(subtitle.trim())}.`,
  ].filter(Boolean);
  return lines.length ? ` ${lines.join(" ")} Do not add any other title text.` : "";
}

export function parseTitle(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
}

export function isJpeg(bytes: Uint8Array) {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function downloadName(title: string, suffix: string) {
  const base = title.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "map";
  return `${base}-${suffix}.jpg`;
}
