import assert from "node:assert/strict";
import test from "node:test";

const { defaultPrompts, defaultSettings, fillTemplate, illustrationPromptWith, parseSettings } = await import("../src/lib/settings.ts");
const { treatments } = await import("../src/config/styles.ts");
const { letteringInstruction } = await import("../src/lib/draft.ts");

const none = { prompt_sketch: null, prompt_edit: null, style_treatments: {} };
const lettering = { title: "The Northmarch", subtitle: "Third Age" };

test("default prompts match the prompt the site shipped with", () => {
  const sketch = illustrationPromptWith(none, "sketch", "vibrant-watercolor", "Add a dragon.", lettering);
  assert.equal(sketch, `Redraw this specific sketch as a finished illustrated fantasy atlas plate. Orient the lettering upright. Remove the table, page edges, shadows and camera perspective. Preserve every shoreline silhouette, road connection, settlement and mountain position relative to the upright drawing. Transcribe legible names exactly beside their features. Use only names or titles supplied in the sketch, the illustration directions or the lettering below. Give the main peak sculptural relief, develop existing woods and settlements into miniature illustrations and keep labels clear. Use a balanced border around the entire map. ${treatments["vibrant-watercolor"]} Additional art direction: Add a dragon.${letteringInstruction(lettering)}`);
  assert.equal(illustrationPromptWith(none, "edit", "loremaster-ink", "Move the river.", lettering),
    "Edit this finished fantasy map. Apply only the requested changes. Preserve its framing, illustration style, layout, and all geography and labels that are unaffected by the edit. Requested changes: Move the river.");
  assert.equal(defaultSettings.unit_markup_cents, 1500);
  assert.equal(defaultSettings.digital_price_cents, 700);
});

test("saved prompts and style descriptions replace the defaults; customer text is never treated as a placeholder", () => {
  const saved = { prompt_sketch: "Paint {style}. Notes: {directions}.{lettering}", prompt_edit: "Change: {directions}", style_treatments: { "loremaster-ink": "sepia ink" } };
  assert.equal(illustrationPromptWith(saved, "sketch", "loremaster-ink", "say {style} twice", { title: "", subtitle: "" }), "Paint sepia ink. Notes: say {style} twice.");
  assert.equal(illustrationPromptWith(saved, "sketch", "nautical-parchment", "x", { title: "", subtitle: "" }), `Paint ${treatments["nautical-parchment"]}. Notes: x.`);
  assert.equal(illustrationPromptWith(saved, "edit", "loremaster-ink", "{lettering}", lettering), "Change: {lettering}");
  assert.equal(fillTemplate("{directions}{unknown}", { directions: "a" }), "a{unknown}");
});

test("admin settings: prices in dollars, placeholders required, defaults stored as null", () => {
  const form = { markup: "12.50", digitalPrice: "9", promptSketch: defaultPrompts.sketch, promptEdit: "", treatments: { ...defaultPrompts.treatments, "vibrant-watercolor": " Bold gouache. " } };
  assert.deepEqual(parseSettings(form), { unit_markup_cents: 1250, digital_price_cents: 900, prompt_sketch: null, prompt_edit: null, style_treatments: { "vibrant-watercolor": "Bold gouache." } });
  assert.equal(parseSettings({ ...form, markup: "0" }).unit_markup_cents, 0);
  assert.match(parseSettings({ ...form, markup: "-1" }).error, /markup/);
  assert.match(parseSettings({ ...form, markup: "1.005" }).error, /markup/);
  assert.match(parseSettings({ ...form, markup: "201" }).error, /markup/);
  assert.match(parseSettings({ ...form, digitalPrice: "0.25" }).error, /digital/);
  assert.match(parseSettings({ ...form, digitalPrice: "" }).error, /digital/);
  assert.match(parseSettings({ ...form, promptSketch: "Draw it. {style} {directions}" }).error, /\{lettering\}/);
  assert.match(parseSettings({ ...form, promptEdit: "Change it." }).error, /\{directions\}/);
  assert.match(parseSettings({ ...form, promptSketch: "x".repeat(6001) }).error, /under 6,000/);
  assert.equal(parseSettings({ ...form, promptEdit: "Only: {directions}" }).prompt_edit, "Only: {directions}");
  assert.ok("error" in parseSettings(null));
});
