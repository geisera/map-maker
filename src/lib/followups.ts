import { createHmac, timingSafeEqual } from "node:crypto";
import { deliver } from "./email.ts";
import { inboxAddress } from "./inbox.ts";
import { derivedSecret, derivedSecrets, orderKey } from "./order-link.ts";

// Follow-up emails (abandoned order: a saved map not ordered, N days after its last studio activity;
// unfinished map; review request), sent by the daily cron from the
// marketing subdomain (MARKETING_FROM, else hello@ on the inbox's domain, mail.worldbuildermaps.com).
// Replies go to the shop inbox. Each email carries an unsubscribe link (and one-click List-Unsubscribe
// headers) and the postal address set in the admin; until that address is set, due emails are held.

export type FollowUpKind = "abandoned_order" | "unfinished_map" | "review_request";
export type Due = { kind: FollowUpKind; subject_id: string; email: string; title: string | null; order_id: string | null };
export type MarketingSettings = {
  abandoned_order_enabled: boolean; abandoned_order_days: number;
  unfinished_map_enabled: boolean; unfinished_map_days: number;
  review_request_enabled: boolean; review_request_days: number;
  postal_address: string | null; updated_at?: string;
};

export const followUpLabels: Record<FollowUpKind, string> = {
  abandoned_order: "Abandoned order", unfinished_map: "Unfinished map", review_request: "Review request",
};

type Env = Record<string, string | undefined>;

export function marketingFrom(env: Env = process.env) {
  const configured = env.MARKETING_FROM?.trim();
  if (configured) return configured;
  const domain = inboxAddress(env)?.split("@")[1];
  return domain ? `Worldbuilder Maps <hello@${domain}>` : null;
}

// Unsubscribe links carry the address and a key made from it and a server secret.
const unsubscribeKeyWith = (secret: Buffer, email: string) => createHmac("sha256", secret).update(`unsubscribe:${email.toLowerCase()}`).digest("base64url").slice(0, 32);
export const unsubscribeKey = (email: string, env: Env = process.env) => unsubscribeKeyWith(derivedSecret("unsubscribe", env), email);
export function validUnsubscribeKey(email: string, key: unknown, env: Env = process.env) {
  if (typeof key !== "string" || key.length !== 32) return false;
  return derivedSecrets("unsubscribe", env).some(secret => timingSafeEqual(Buffer.from(unsubscribeKeyWith(secret, email)), Buffer.from(key)));
}
export const unsubscribeUrl = (appUrl: string, email: string, env: Env = process.env) =>
  `${appUrl}/unsubscribe?${new URLSearchParams({ email, key: unsubscribeKey(email, env) })}`;

export const reviewUrl = (appUrl: string, orderId: string, env: Env = process.env) => `${appUrl}/review/${orderId}?key=${orderKey(orderId, env)}`;

const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export function followUpEmail(due: Due, context: { appUrl: string; postalAddress: string }, env: Env = process.env) {
  const map = due.title ? `your map “${due.title}”` : "your map";
  const studio = `${context.appUrl}/create`, account = `${context.appUrl}/account`;
  let subject: string, lines: string[];
  if (due.kind === "abandoned_order") {
    subject = "Your map is ready to order";
    lines = [`${map[0].toUpperCase()}${map.slice(1)} is saved, but it hasn't been ordered yet. You can order it as a printed poster or canvas, or as a high-resolution digital file.`,
      `Pick up where you left off: ${studio}`, `On another device, sign in with ${due.email} at ${account} and open the map from Your maps.`];
  } else if (due.kind === "unfinished_map") {
    subject = "Your map is waiting in the studio";
    lines = [`${map[0].toUpperCase()}${map.slice(1)} is saved and waiting for you. You can illustrate it, change the style, or order it as a print.`,
      `Open the studio: ${studio}`, `On another device, sign in with ${due.email} at ${account} and open the map from Your maps.`];
  } else {
    subject = "How did your map print turn out?";
    lines = [`Your print of ${map} should have arrived by now. We'd love to hear how it turned out: a thumbs up or down and a few words take a minute.`,
      `Leave a review: ${reviewUrl(context.appUrl, due.order_id ?? due.subject_id, env)}`,
      "If anything is wrong with your print, reply to this email and we'll put it right."];
  }
  const unsubscribe = unsubscribeUrl(context.appUrl, due.email, env);
  const footer = ["—", "Worldbuilder Maps", ...context.postalAddress.split(/\r?\n/).map(line => line.trim()).filter(Boolean),
    `You're receiving this because you gave us this address when you saved a map, signed in or ordered. Unsubscribe: ${unsubscribe}`];
  const text = [...lines, "", ...footer].join("\n");
  const html = [...lines.map(line => `<p>${escape(line).replace(/(https?:\/\/[^\s)]+)/g, '<a href="$1">$1</a>')}</p>`),
    `<p style="color:#6b6b6b;font-size:12px">Worldbuilder Maps<br>${context.postalAddress.split(/\r?\n/).map(line => escape(line.trim())).filter(Boolean).join("<br>")}<br>`
      + `You're receiving this because you gave us this address when you saved a map, signed in or ordered. <a href="${escape(unsubscribe)}">Unsubscribe</a></p>`].join("\n");
  return { subject, text, html, unsubscribe };
}

export async function sendFollowUp(due: Due, context: { appUrl: string; postalAddress: string }, env: Env = process.env) {
  const from = marketingFrom(env);
  if (!from || !env.RESEND_API_KEY?.trim()) throw new Error("Email is not configured (RESEND_API_KEY and MARKETING_FROM or INBOX_ADDRESS).");
  const message = followUpEmail(due, context, env);
  const oneClick = `${context.appUrl}/api/unsubscribe?${new URLSearchParams({ email: due.email, key: unsubscribeKey(due.email, env) })}`;
  return deliver(env, {
    from, to: [due.email], subject: message.subject, text: message.text, html: message.html,
    reply_to: inboxAddress(env) ?? undefined,
    headers: { "List-Unsubscribe": `<${oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  }, `followup-${due.kind}-${due.subject_id}`);
}

// Checks the admin's settings form.
export function parseSettings(body: Record<string, unknown> | null): MarketingSettings | { error: string } {
  const days = (key: string, max: number) => {
    const value = Number(body?.[key]);
    return Number.isInteger(value) && value >= 1 && value <= max ? value : null;
  };
  const abandoned = days("abandoned_order_days", 60), unfinished = days("unfinished_map_days", 300), review = days("review_request_days", 90);
  if (abandoned == null) return { error: "Abandoned order: choose 1 to 60 days." };
  if (unfinished == null) return { error: "Unfinished map: choose 1 to 300 days." };
  if (review == null) return { error: "Review request: choose 1 to 90 days." };
  const address = typeof body?.postal_address === "string" ? body.postal_address.trim().replace(/\r\n/g, "\n") : "";
  if (address && (address.length < 10 || address.length > 300)) return { error: "The postal address should be 10 to 300 characters." };
  return {
    abandoned_order_enabled: body?.abandoned_order_enabled === true, abandoned_order_days: abandoned,
    unfinished_map_enabled: body?.unfinished_map_enabled === true, unfinished_map_days: unfinished,
    review_request_enabled: body?.review_request_enabled === true, review_request_days: review,
    postal_address: address || null,
  };
}

// Checks a review: thumbs up or down, and an optional name and comment.
export function parseReview(body: Record<string, unknown> | null) {
  if (typeof body?.thumbsUp !== "boolean") return { error: "Choose thumbs up or thumbs down." } as const;
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  const comment = typeof body.comment === "string" ? body.comment.trim() : "";
  if (comment.length > 2000) return { error: "Keep the review under 2,000 characters." } as const;
  return { thumbsUp: body.thumbsUp, name: name || null, comment: comment || null } as const;
}
