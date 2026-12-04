export const treatments = {
  "loremaster-ink": "Warm ivory parchment, fine sepia engraving, crosshatched peaks, tiny inked trees, faded blue lake washes, an interlaced border and restrained crimson accents.",
  "nautical-parchment": "An antique maritime chart with indigo soundings, fine engraved coastlines, ochre parchment and restrained compass ornament.",
  "vibrant-watercolor": "Luminous layered watercolor terrain, translucent blue water, expressive woodland pigments and crisp ink lettering.",
};

// Compatibility for saved sketches from the original ink preset.
export function normalizeStyle(value: unknown) {
  return value === "tolkien-ink" ? "loremaster-ink" : value;
}

// Display names, as the studio shows them (also used on the packing slip).
export const styleNames: Record<string, string> = {
  "loremaster-ink": "Loremaster’s Ink",
  "nautical-parchment": "Aged Nautical Parchment",
  "vibrant-watercolor": "Vibrant Watercolor",
};
