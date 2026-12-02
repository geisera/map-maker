import { pricing } from "../config/catalog.ts";

// Checkout runs only when COMMERCE_MODE is "test" or "live", and only with keys that match the mode.
// Test mode uses Prodigi's sandbox and Stripe test keys; live mode uses production hosts and live keys.

export class CommerceUnavailable extends Error {}

export type CommerceConfig = {
  mode: "test" | "live";
  prodigiBase: string;
  prodigiKey: string;
  stripeKey: string;
  stripeHost: { host: string; port: number; protocol: "http" | "https" } | null;
  appUrl: string | null;
};

const prodigiHosts = { test: "https://api.sandbox.prodigi.com/v4.0", live: "https://api.prodigi.com/v4.0" };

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
  if (mode === "live" && !pricing.pricingConfirmed) throw new CommerceUnavailable("Retail pricing has not been confirmed for live checkout.");
  if (mode === "live" && !env.PUBLIC_APP_URL) throw new CommerceUnavailable("PUBLIC_APP_URL is required for live checkout.");

  // Local stand-ins are only honoured in test mode.
  let stripeHost: CommerceConfig["stripeHost"] = null;
  if (mode === "test" && env.STRIPE_API_BASE) {
    const url = new URL(env.STRIPE_API_BASE);
    stripeHost = { host: url.hostname, port: Number(url.port || (url.protocol === "http:" ? 80 : 443)), protocol: url.protocol === "http:" ? "http" : "https" };
  }
  return {
    mode, prodigiKey, stripeKey, stripeHost,
    prodigiBase: mode === "test" && env.PRODIGI_API_BASE ? env.PRODIGI_API_BASE.replace(/\/$/, "") : prodigiHosts[mode],
    appUrl: env.PUBLIC_APP_URL?.replace(/\/$/, "") ?? null,
  };
}
