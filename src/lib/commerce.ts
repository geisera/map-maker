import { pricing } from "../config/catalog.ts";

// Checkout runs only when COMMERCE_MODE is "test" or "live", and only with keys that match the mode.
// Prodigi API v5 uses one host for both environments; the key's prefix selects the environment:
// `sandbox_…` (no fulfilment or charges) in test mode, `live_…` in live mode.

// `code` and `message` name the setting at fault and describe keys only by their prefix, so both are
// safe to log and to return from /api/catalog. They never contain a key.
export type CommerceProblem = "mode_off" | "mode_invalid" | "keys_missing" | "stripe_key_mode" | "prodigi_key_mode"
  | "pricing_unconfirmed" | "app_url_missing" | "stand_in_invalid";
export class CommerceUnavailable extends Error {
  readonly code: CommerceProblem;
  constructor(message: string, code: CommerceProblem = "mode_off") { super(message); this.code = code; }
}

// Values pasted into a dashboard often carry spaces, a trailing newline or quotes.
export function cleanSetting(value: string | undefined) {
  const trimmed = value?.trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  return trimmed ? trimmed : undefined;
}

// Describes a key without revealing it: its recognisable prefix, or that it has none.
export function describeKey(value: string | undefined) {
  if (!value) return "is not set";
  const prefix = /^(sk_test_|sk_live_|rk_test_|rk_live_|pk_test_|pk_live_|sandbox_|live_|test_|whsec_)/.exec(value)?.[1];
  return prefix ? `starts with ${prefix}` : "has no recognised prefix";
}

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
  const mode = cleanSetting(env.COMMERCE_MODE)?.toLowerCase() ?? "off";
  return mode === "test" || mode === "live" ? mode : "off";
}

export function commerceConfig(env: Record<string, string | undefined> = process.env): CommerceConfig {
  const mode = commerceMode(env);
  if (mode === "off") {
    const raw = cleanSetting(env.COMMERCE_MODE);
    if (!raw) throw new CommerceUnavailable("Print ordering is not open yet: COMMERCE_MODE is not set.", "mode_off");
    if (raw.toLowerCase() !== "off")
      throw new CommerceUnavailable(`COMMERCE_MODE must be "test", "live" or "off" (it is set to a ${raw.length}-character value).`, "mode_invalid");
    throw new CommerceUnavailable("Print ordering is off: COMMERCE_MODE is \"off\".", "mode_off");
  }
  const prodigiKey = cleanSetting(env.PRODIGI_API_KEY);
  const stripeKey = cleanSetting(env.STRIPE_SECRET_KEY);
  if (!prodigiKey || !stripeKey) {
    const missing = [!stripeKey && "STRIPE_SECRET_KEY", !prodigiKey && "PRODIGI_API_KEY"].filter(Boolean).join(" and ");
    throw new CommerceUnavailable(`Print ordering is not configured: ${missing} ${missing.includes(" and ") ? "are" : "is"} not set.`, "keys_missing");
  }
  const keyMode = /^(sk|rk)_test_/.test(stripeKey) ? "test" : /^(sk|rk)_live_/.test(stripeKey) ? "live" : null;
  if (keyMode !== mode) throw new CommerceUnavailable(`STRIPE_SECRET_KEY ${describeKey(stripeKey)}; COMMERCE_MODE=${mode} needs a secret or restricted ${mode} key (sk_${mode}_ or rk_${mode}_).`, "stripe_key_mode");
  const prodigiKeyForMode = prodigiKeyFor(mode, prodigiKey);
  if (!prodigiKeyForMode) throw new CommerceUnavailable(`PRODIGI_API_KEY ${describeKey(prodigiKey)}; COMMERCE_MODE=${mode} needs a ${mode === "test" ? "sandbox" : "live"} key (with or without ${prodigiPrefixes[mode]}).`, "prodigi_key_mode");
  if (mode === "live" && !pricing.pricingConfirmed) throw new CommerceUnavailable("Live checkout needs confirmed retail pricing (pricing.pricingConfirmed in src/config/catalog.ts).", "pricing_unconfirmed");
  const appUrl = cleanSetting(env.PUBLIC_APP_URL);
  if (mode === "live" && !appUrl) throw new CommerceUnavailable("PUBLIC_APP_URL is required for live checkout.", "app_url_missing");

  // Local stand-ins are only honoured in test mode.
  let stripeHost: CommerceConfig["stripeHost"] = null;
  const stripeBase = cleanSetting(env.STRIPE_API_BASE), prodigiBase = cleanSetting(env.PRODIGI_API_BASE);
  if (mode === "test" && stripeBase) {
    let url: URL;
    try { url = new URL(stripeBase); } catch { throw new CommerceUnavailable("STRIPE_API_BASE is not a valid URL; remove it unless you are using the local stand-in.", "stand_in_invalid"); }
    stripeHost = { host: url.hostname, port: Number(url.port || (url.protocol === "http:" ? 80 : 443)), protocol: url.protocol === "http:" ? "http" : "https" };
  }
  return {
    mode, prodigiKey: prodigiKeyForMode, stripeKey, stripeHost,
    prodigiBase: mode === "test" && prodigiBase ? prodigiBase.replace(/\/$/, "") : prodigiHost,
    appUrl: appUrl?.replace(/\/$/, "") ?? null,
  };
}
