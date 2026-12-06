// Print catalogue for checkout. Keep this module free of imports so tests can load it directly.
//
// Every SKU, option value, dimension and bleed here is TODO(verify) against Prodigi. Before a product is
// quoted, the server reads Prodigi's product details and refuses any product whose dimensions, options,
// US shipping or print area do not match this file (src/lib/prodigi.ts).

export const currency = "USD";
export const destinationCountry = "US";
export const quoteLifetimeMinutes = 30;
export const maxCopies = 10;

// Retail price per print = Prodigi's unit cost + this markup. Shipping is charged at Prodigi's cost.
// Server-only: the markup is applied in /api/quotes; customers see only the unit price, shipping and total.
// Confirmed by the owner on 2026-12-03 for live checkout: $15 per print.
export const pricing = { unitMarkupCents: 1500, pricingConfirmed: true };

// Prodigi's cost can drift by a few cents between the quote and the order (currency conversion).
// Fulfilment absorbs a rise up to the larger of these from the markup; a bigger rise holds the order.
export const supplierCostTolerance = { cents: 100, percent: 2 };

export function costRiseAllowed(quotedCents: number, currentCents: number) {
  const allowed = Math.max(supplierCostTolerance.cents, Math.ceil(quotedCents * supplierCostTolerance.percent / 100));
  return currentCents - quotedCents <= allowed;
}

// Before checkout the customer gives a ZIP code and state, which Prodigi needs to quote delivery.
// US states and DC; territories and military addresses are not offered yet. TODO(verify) with Prodigi.
export const usStates = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
} as const;
export type UsState = keyof typeof usStates;

export function parseDeliveryArea(postalCode: unknown, state: unknown) {
  if (typeof postalCode !== "string" || typeof state !== "string") return null;
  const zip = postalCode.trim();
  if (!/^\d{5}(-\d{4})?$/.test(zip) || !Object.hasOwn(usStates, state)) return null;
  return { postalCode: zip, state: state as UsState };
}

export const shippingMethods = {
  Budget: "Budget",
  Standard: "Standard",
  Express: "Express",
} as const;
export type ShippingMethod = keyof typeof shippingMethods;

// Business days in transit after printing, by SKU and method, from Prodigi's US price sheet
// (prodigi-madeinusa.csv, December 2026), except Budget and Standard: owner-specified 6–10 and 4–6 business days.
// Prodigi's API gives costs but no times. TODO(verify) with Prodigi.
export const transitDays: Record<string, Record<ShippingMethod, [number, number]>> = {
  "GLOBAL-FAP-12X18": { Budget: [6, 10], Standard: [4, 6], Express: [1, 3] },
  "GLOBAL-FAP-16X24": { Budget: [6, 10], Standard: [4, 6], Express: [1, 3] },
  "GLOBAL-FAP-24X36": { Budget: [6, 10], Standard: [4, 6], Express: [1, 3] },
  "GLOBAL-CAN-12X18": { Budget: [6, 10], Standard: [4, 6], Express: [1, 3] },
  "GLOBAL-CAN-16X24": { Budget: [6, 10], Standard: [4, 6], Express: [1, 3] },
  "GLOBAL-CAN-24X36": { Budget: [6, 10], Standard: [4, 6], Express: [1, 3] },
};

// All sizes share the 2:3 shape of the studio's portrait and landscape frames.
export const sizes = {
  "12x18": { shortIn: 12, longIn: 18, label: "12 × 18 in" },
  "16x24": { shortIn: 16, longIn: 24, label: "16 × 24 in" },
  "24x36": { shortIn: 24, longIn: 36, label: "24 × 36 in" },
} as const;
export type SizeKey = keyof typeof sizes;

type Option = { attribute: string; label: string; values: Record<string, string> };

export type Product = {
  label: string;
  // Plural name for "from" prices ("Posters from $25").
  plural: string;
  description: string;
  skuPrefix: string;
  // Image area that may be trimmed or wrapped out of view at each edge, in inches.
  bleedIn: number;
  // Keep lettering and borders at least this far inside the trim line, in inches.
  safeIn: number;
  option?: Option;
};

export const products = {
  poster: {
    label: "Fine art poster",
    plural: "Posters",
    description: "Unframed print on matte fine art paper.",
    skuPrefix: "GLOBAL-FAP",
    bleedIn: 0.125,
    safeIn: 0.25,
  },
  canvas: {
    label: "Stretched canvas",
    plural: "Canvas",
    description: "Gallery canvas on a wooden stretcher bar.",
    skuPrefix: "GLOBAL-CAN",
    bleedIn: 0.125,
    safeIn: 0.5,
    option: { attribute: "wrap", label: "Canvas edges", values: { MirrorWrap: "Mirrored image", Black: "Black", White: "White" } },
  },
} as const satisfies Record<string, Product>;
export type ProductKey = keyof typeof products;

export function skuFor(product: ProductKey, size: SizeKey) {
  const { shortIn, longIn } = sizes[size];
  return `${products[product].skuPrefix}-${shortIn}X${longIn}`;
}

export type Selection = { product: ProductKey; size: SizeKey; option: string | null };

// Validates a selection from the browser and returns the Prodigi attributes it implies.
export function parseSelection(value: unknown): (Selection & { sku: string; attributes: Record<string, string> }) | null {
  if (typeof value !== "object" || value === null) return null;
  const { product, size, option } = value as Record<string, unknown>;
  if (typeof product !== "string" || !Object.hasOwn(products, product)) return null;
  if (typeof size !== "string" || !Object.hasOwn(sizes, size)) return null;
  const definition: Product = products[product as ProductKey];
  if (!definition.option) {
    if (option !== null && option !== undefined) return null;
    return { product: product as ProductKey, size: size as SizeKey, option: null, sku: skuFor(product as ProductKey, size as SizeKey), attributes: {} };
  }
  if (typeof option !== "string" || !Object.hasOwn(definition.option.values, option)) return null;
  return {
    product: product as ProductKey, size: size as SizeKey, option,
    sku: skuFor(product as ProductKey, size as SizeKey), attributes: { [definition.option.attribute]: option },
  };
}
