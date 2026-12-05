import type Stripe from "stripe";
import type { CommerceConfig } from "./commerce.ts";
import { stripeClient } from "./stripe-client.ts";

// Discount codes are Stripe promotion codes, each on its own coupon (a percentage or an amount off).
// Customers type a code in the studio's order form; it is checked here, then applied to the Stripe
// Checkout Session. Stripe applies discounts to the line items only, so shipping is never discounted.
// The admin creates codes (/admin/discounts) with an optional expiry date and an optional single use.

export const codeMetadata = { source: "worldbuilder-admin" } as const;

export type DiscountCode = {
  id: string; code: string; active: boolean;
  percentOff: number | null; amountOffCents: number | null; currency: string | null;
  expiresAt: string | null; maxRedemptions: number | null; timesRedeemed: number; createdAt: string;
};

export type CodeCheck =
  | { valid: true; id: string; code: string; description: string }
  | { valid: false; reason: "unknown" | "expired" | "used" | "inactive"; message: string };

// Codes are letters and digits, 3 to 32 of them; typed codes are matched without case.
export function normalizeCode(value: unknown) {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z0-9]{3,32}$/.test(code) ? code : null;
}

export function describeDiscount(code: Pick<DiscountCode, "percentOff" | "amountOffCents" | "currency">) {
  if (code.percentOff != null) return `${Number.isInteger(code.percentOff) ? code.percentOff : code.percentOff.toFixed(2)}% off your prints`;
  if (code.amountOffCents != null)
    return `${new Intl.NumberFormat("en-US", { style: "currency", currency: (code.currency ?? "usd").toUpperCase() }).format(code.amountOffCents / 100)} off your prints`;
  return "A discount on your prints";
}

const couponOf = (promotion: Stripe.PromotionCode) => {
  const coupon = promotion.promotion?.coupon;
  return coupon && typeof coupon === "object" ? coupon : null;
};

export function toDiscountCode(promotion: Stripe.PromotionCode): DiscountCode {
  const coupon = couponOf(promotion);
  return {
    id: promotion.id, code: promotion.code, active: promotion.active,
    percentOff: coupon?.percent_off ?? null, amountOffCents: coupon?.amount_off ?? null, currency: coupon?.currency ?? null,
    expiresAt: promotion.expires_at ? new Date(promotion.expires_at * 1000).toISOString() : null,
    maxRedemptions: promotion.max_redemptions, timesRedeemed: promotion.times_redeemed,
    createdAt: new Date(promotion.created * 1000).toISOString(),
  };
}

// Why a promotion code can't be used now, or null when it can.
export function unusableReason(promotion: Stripe.PromotionCode, currency: string, now = Date.now()): Exclude<CodeCheck, { valid: true }>["reason"] | null {
  const coupon = couponOf(promotion);
  if (promotion.expires_at && promotion.expires_at * 1000 <= now) return "expired";
  if (promotion.max_redemptions != null && promotion.times_redeemed >= promotion.max_redemptions) return "used";
  if (!promotion.active || !coupon || !coupon.valid) return "inactive";
  // Codes limited to products or customers, or with a minimum, are not ones this site makes.
  if (coupon.applies_to?.products?.length || promotion.customer || promotion.restrictions?.minimum_amount) return "inactive";
  if (coupon.amount_off != null && coupon.currency?.toLowerCase() !== currency.toLowerCase()) return "inactive";
  return null;
}

const messages = {
  unknown: "That discount code isn't valid. Check the spelling and try again.",
  expired: "That discount code has expired.",
  used: "That discount code has already been used.",
  inactive: "That discount code can't be used.",
} as const;

export async function checkCode(config: CommerceConfig, code: string, currency = "USD"): Promise<CodeCheck> {
  const stripe = stripeClient(config);
  const found = await stripe.promotionCodes.list({ code, limit: 10, expand: ["data.promotion.coupon"] });
  // The same code can exist inactive alongside an active one; prefer one that works.
  const usable = found.data.find(item => !unusableReason(item, currency));
  if (usable) return { valid: true, id: usable.id, code: usable.code, description: describeDiscount(toDiscountCode(usable)) };
  const latest = [...found.data].sort((a, b) => b.created - a.created)[0];
  const reason = latest ? unusableReason(latest, currency) ?? "inactive" : "unknown";
  return { valid: false, reason, message: messages[reason] };
}

export async function listCodes(config: CommerceConfig) {
  const stripe = stripeClient(config);
  const page = await stripe.promotionCodes.list({ limit: 100, expand: ["data.promotion.coupon"] });
  return page.data.map(toDiscountCode).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export type NewCode = { code: string; percentOff?: number; amountOffCents?: number; expiresAt?: Date | null; oneTime: boolean };

// Checks the admin's form: a code, exactly one of a percentage (1–100) or an amount (in cents), and an
// expiry in the future when given.
export function parseNewCode(body: Record<string, unknown> | null, now = Date.now()): NewCode | { error: string } {
  const code = normalizeCode(body?.code);
  if (!code) return { error: "Codes are 3 to 32 letters and digits, such as LAUNCH20." };
  const percent = body?.percentOff == null || body.percentOff === "" ? null : Number(body.percentOff);
  const amount = body?.amountOff == null || body.amountOff === "" ? null : Number(body.amountOff);
  if ((percent == null) === (amount == null)) return { error: "Give either a percentage or an amount off." };
  if (percent != null && !(Number.isFinite(percent) && percent > 0 && percent <= 100 && Math.round(percent * 100) === percent * 100))
    return { error: "The percentage must be between 0.01 and 100." };
  if (amount != null && !(Number.isFinite(amount) && amount >= 0.5 && amount <= 1000 && Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6))
    return { error: "The amount must be between $0.50 and $1,000." };
  let expiresAt: Date | null = null;
  if (typeof body?.expiresOn === "string" && body.expiresOn) {
    // A date (YYYY-MM-DD) means the code works through the end of that day, Eastern time.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.expiresOn)) return { error: "Choose a valid expiry date." };
    expiresAt = endOfEasternDay(body.expiresOn);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now) return { error: "The expiry date must be today or later." };
  }
  return { code, ...(percent != null ? { percentOff: percent } : { amountOffCents: Math.round(amount! * 100) }), expiresAt, oneTime: body?.oneTime === true };
}

// 23:59:59 Eastern on the given day (handles daylight saving time).
export function endOfEasternDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  let guess = Date.UTC(y, m - 1, d + 1, 5) - 1000;
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(guess)).map(part => [part.type, part.value]));
    const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    guess += Date.UTC(y, m - 1, d, 23, 59, 59) - shown;
  }
  return new Date(guess);
}

export class CodeTaken extends Error {}

export async function createCode(config: CommerceConfig, input: NewCode, currency = "USD") {
  const stripe = stripeClient(config);
  const existing = await stripe.promotionCodes.list({ code: input.code, active: true, limit: 1 });
  if (existing.data.length) throw new CodeTaken(`${input.code} already exists. Choose another code, or deactivate the old one first.`);
  const coupon = await stripe.coupons.create({
    name: input.code, duration: "once", metadata: codeMetadata,
    ...(input.percentOff != null ? { percent_off: input.percentOff } : { amount_off: input.amountOffCents, currency: currency.toLowerCase() }),
  });
  const promotion = await stripe.promotionCodes.create({
    promotion: { type: "coupon", coupon: coupon.id }, code: input.code, metadata: codeMetadata,
    ...(input.expiresAt ? { expires_at: Math.floor(input.expiresAt.getTime() / 1000) } : {}),
    ...(input.oneTime ? { max_redemptions: 1 } : {}),
  }, { idempotencyKey: `promotion-${coupon.id}` });
  return toDiscountCode({ ...promotion, promotion: { ...promotion.promotion, coupon } });
}

export async function deactivateCode(config: CommerceConfig, id: string) {
  const stripe = stripeClient(config);
  const promotion = await stripe.promotionCodes.update(id, { active: false, expand: ["promotion.coupon"] });
  return toDiscountCode(promotion);
}
