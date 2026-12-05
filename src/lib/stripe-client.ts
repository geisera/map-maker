import Stripe from "stripe";
import type { CommerceConfig } from "./commerce.ts";

// A Stripe client for the configured mode (and the test stand-in's address, when set).
export const stripeClient = (config: CommerceConfig) =>
  new Stripe(config.stripeKey, { maxNetworkRetries: 2, timeout: 20000, ...(config.stripeHost ?? {}) });
