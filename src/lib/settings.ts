import { treatments } from "../config/styles.ts";
import { pricing } from "../config/catalog.ts";
import { digitalFile } from "../config/digital.ts";
import { letteringInstruction, type Personalization } from "./draft.ts";

// Settings the admin can change at /admin/settings without a deploy (map_app_settings): the markup on
// each print, the digital file's price, and the illustration prompt. Prompt fields left empty use the
// defaults below, which are the prompts the site shipped with.

export type StyleKey = keyof typeof treatments;
export const styleKeys = Object.keys(treatments) as StyleKey[];

// Placeholders the templates fill in: the style's treatment, the customer's directions (or requested
// edit) and the title lettering instruction.
export const placeholders = { style: "{style}", directions: "{directions}", lettering: "{lettering}" } as const;

export const defaultPrompts = {
  sketch: "Redraw this specific sketch as a finished illustrated fantasy atlas plate. Orient the lettering upright. Remove the table, page edges, shadows and camera perspective. Preserve every shoreline silhouette, road connection, settlement and mountain position relative to the upright drawing. Transcribe legible names exactly beside their features. Use only names or titles supplied in the sketch, the illustration directions or the lettering below. Give the main peak sculptural relief, develop existing woods and settlements into miniature illustrations and keep labels clear. Use a balanced border around the entire map. {style} Additional art direction: {directions}{lettering}",
  edit: "Edit this finished fantasy map. Apply only the requested changes. Preserve its framing, illustration style, layout, and all geography and labels that are unaffected by the edit. Requested changes: {directions}",
  treatments: treatments as Record<StyleKey, string>,
};

export type AppSettings = {
  unit_markup_cents: number; digital_price_cents: number;
  prompt_sketch: string | null; prompt_edit: string | null; style_treatments: Partial<Record<StyleKey, string>>;
  updated_at?: string; updated_by?: string | null;
};

export const defaultSettings: AppSettings = {
  unit_markup_cents: pricing.unitMarkupCents, digital_price_cents: digitalFile.priceCents,
  prompt_sketch: null, prompt_edit: null, style_treatments: {},
};

// The prompt in effect: the saved text where there is one, else the default.
export function effectivePrompts(settings: Pick<AppSettings, "prompt_sketch" | "prompt_edit" | "style_treatments">) {
  return {
    sketch: settings.prompt_sketch?.trim() || defaultPrompts.sketch,
    edit: settings.prompt_edit?.trim() || defaultPrompts.edit,
    treatments: Object.fromEntries(styleKeys.map(key => [key, settings.style_treatments?.[key]?.trim() || defaultPrompts.treatments[key]])) as Record<StyleKey, string>,
  };
}

// Fills a template. Placeholders are replaced once each, in one pass, so text the customer typed (which
// could itself contain "{style}") is never treated as a placeholder.
export function fillTemplate(template: string, values: { style?: string; directions: string; lettering?: string }) {
  return template.replace(/\{(style|directions|lettering)\}/g, (_, name: "style" | "directions" | "lettering") => values[name] ?? "");
}

export function illustrationPromptWith(settings: Pick<AppSettings, "prompt_sketch" | "prompt_edit" | "style_treatments">,
  mode: "sketch" | "edit", style: StyleKey, directions: string, personalization: Personalization) {
  const prompts = effectivePrompts(settings);
  return mode === "edit"
    ? fillTemplate(prompts.edit, { directions })
    : fillTemplate(prompts.sketch, { style: prompts.treatments[style] ?? defaultPrompts.treatments[style], directions, lettering: letteringInstruction(personalization) });
}

const dollarsToCents = (value: unknown) => {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && Math.abs(number * 100 - Math.round(number * 100)) < 1e-6 ? Math.round(number * 100) : null;
};

// Checks the admin's form: dollars for the prices; prompt fields equal to the default (or empty) are
// stored as null so later changes to the defaults apply. A template must keep its placeholders, or the
// customer's choices would be left out of the prompt.
export function parseSettings(body: Record<string, unknown> | null): Omit<AppSettings, "updated_at" | "updated_by"> | { error: string } {
  const markup = dollarsToCents(body?.markup);
  if (markup == null || markup < 0 || markup > 20000) return { error: "The markup must be between $0 and $200." };
  const digital = dollarsToCents(body?.digitalPrice);
  if (digital == null || digital < 50 || digital > 50000) return { error: "The digital file's price must be between $0.50 and $500." };
  const text = (value: unknown) => typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
  const sketch = text(body?.promptSketch), edit = text(body?.promptEdit);
  for (const [label, value, max] of [["The sketch prompt", sketch, 6000], ["The edit prompt", edit, 6000]] as const)
    if (value.length > max) return { error: `${label} must be under ${max.toLocaleString("en-US")} characters.` };
  if (sketch) for (const placeholder of Object.values(placeholders))
    if (!sketch.includes(placeholder)) return { error: `The sketch prompt must include ${placeholder}.` };
  if (edit && !edit.includes(placeholders.directions)) return { error: `The edit prompt must include ${placeholders.directions}.` };
  const given = (body?.treatments && typeof body.treatments === "object" ? body.treatments : {}) as Record<string, unknown>;
  const styleTreatments: Partial<Record<StyleKey, string>> = {};
  for (const key of styleKeys) {
    const value = text(given[key]);
    if (value.length > 2000) return { error: "Each style's description must be under 2,000 characters." };
    if (value && value !== defaultPrompts.treatments[key]) styleTreatments[key] = value;
  }
  return {
    unit_markup_cents: markup, digital_price_cents: digital,
    prompt_sketch: sketch && sketch !== defaultPrompts.sketch ? sketch : null,
    prompt_edit: edit && edit !== defaultPrompts.edit ? edit : null,
    style_treatments: styleTreatments,
  };
}
