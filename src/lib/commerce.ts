import { pricing } from "../config/catalog.ts";

// Checkout runs only when COMMERCE_MODE is "test" or "live", and only with keys that match the mode.
// Prodigi API v5 uses one host for both environments; the key's prefix selects the environment:
// `sandbox_…` (no fulfilment or charges) in test mode, `live_…` in live mode.

export class CommerceUnavailable extends Error {}

export type CommerceConfig = {
  mode: "test" | "live";
  prodigiBase: string;
  prodigiKey: string;
  stripeKey: string;
  stripeHost: { host: string; port: number; protocol: "http" | "https" } | null;
  appUrl: string | null;
};

const prodigiHost = "https://api.prodigi.com/v5";
const prodigiPrefixes = { test: "sandbox_", live: "live_" } as const;

// Dashboards show keys without the v5 prefix; add the one for this mode, and refuse a key prefixed for the other.
export function prodigiKeyFor(mode: "test" | "live", key: string) {
  const trimmed = key.trim();
  const other = prodigiPrefixes[mode === "test" ? "live" : "test"];
  if (trimmed.startsWith(other) || trimmed.startsWith("test_")) return null;
  return trimmed.startsWith(prodigiPrefixes[mode]) ? trimmed : prodigiPrefixes[mode] + trimmed;
}

export function commerceMode(env: Record<string, string | undefined> = process.env) {
  const mode = env.COMMERCE_MODE ?? "off";
  return mode === "test" || mode === "live" ? mode : "off";
}

export function commerceConfig(env: Record<string, string | undefined> = process.env): CommerceConfig {
  const mode = commerceMode(env);
  if (mode === "off") throw new CommerceUnavailable("Print ordering is not open yet.");
  const prodigiKey = env.PRODIGI_API_KEY;
  const stripeKey = env.STRIPE_SECRET_KEY;
  if (!prodigiKey || !stripeKey) throw new CommerceUnavailable("Print ordering is not configured.");
  const keyMode = /^(sk|rk)_test_/.test(stripeKey) ? "test" : /^(sk|rk)_live_/.test(stripeKey) ? "live" : null;
  if (keyMode !== mode) throw new CommerceUnavailable(`The Stripe key does not match COMMERCE_MODE=${mode}.`);
  const prodigiKeyForMode = prodigiKeyFor(mode, prodigiKey);
  if (!prodigiKeyForMode) throw new CommerceUnavailable(`The Prodigi key does not match COMMERCE_MODE=${mode}; use a ${prodigiPrefixes[mode]} key.`);
  if (mode === "live" && !pricing.pricingConfirmed) throw new CommerceUnavailable("Retail pricing has not been confirmed for live checkout.");
  if (mode === "live" && !env.PUBLIC_APP_URL) throw new CommerceUnavailable("PUBLIC_APP_URL is required for live checkout.");

  // Local stand-ins are only honoured in test mode.
  let stripeHost: CommerceConfig["stripeHost"] = null;
  if (mode === "test" && env.STRIPE_API_BASE) {
    const url = new URL(env.STRIPE_API_BASE);
    stripeHost = { host: url.hostname, port: Number(url.port || (url.protocol === "http:" ? 80 : 443)), protocol: url.protocol === "http:" ? "http" : "https" };
  }
  return {
    mode, prodigiKey: prodigiKeyForMode, stripeKey, stripeHost,
    prodigiBase: mode === "test" && env.PRODIGI_API_BASE ? env.PRODIGI_API_BASE.replace(/\/$/, "") : prodigiHost,
    appUrl: env.PUBLIC_APP_URL?.replace(/\/$/, "") ?? null,
  };
}
