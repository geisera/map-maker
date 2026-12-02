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
// TODO(verify): placeholder markup. Live checkout refuses to start until pricingConfirmed is true.
export const pricing = { unitMarkupCents: 1500, pricingConfirmed: false };

export const shippingMethods = {
  Budget: "Budget",
  Standard: "Standard",
  Express: "Express",
} as const;
export type ShippingMethod = keyof typeof shippingMethods;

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
    description: "Unframed print on matte fine art paper.",
    skuPrefix: "GLOBAL-FAP",
    bleedIn: 0.125,
    safeIn: 0.25,
  },
  framed: {
    label: "Framed print",
    description: "Classic wooden frame with a mount, ready to hang.",
    skuPrefix: "GLOBAL-CFPM",
    bleedIn: 0.25,
    safeIn: 0.5,
    option: { attribute: "color", label: "Frame colour", values: { black: "Black", white: "White", natural: "Natural wood" } },
  },
  canvas: {
    label: "Stretched canvas",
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
