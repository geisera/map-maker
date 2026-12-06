import { createHash } from "node:crypto";
import { inboxAddress } from "./inbox.ts";
import { categoryLabel, type FeedbackCategory } from "./feedback.ts";
import { illustrationsPerVisitorPerDay } from "../config/limits.ts";
import { orderUrl } from "./order-link.ts";
import { formatCents } from "./pricing.ts";
import { carrierLabel, trackingLink } from "./shipping.ts";
import { finishEmail, reserveEmail, type Shipment } from "./storage.ts";

// Customer emails through Resend (https://resend.com/docs/api-reference/emails/send-email).
// Needs RESEND_API_KEY and EMAIL_FROM; without them each email is recorded as skipped and logged.
// Every kind is sent at most once per order (map_order_emails).

const trackingFor = (shipment: { carrier: string | null; trackingNumber: string | null; trackingUrl: string | null }) =>
  trackingLink(shipment.carrier, shipment.trackingNumber, shipment.trackingUrl);

export type EmailKind = "confirmed" | "shipped" | "problem" | "refunded" | "digital";
export type EmailOrder = {
  id: string; reference: string; to: string | null; name: string | null; totalCents: number; currency: string;
  description: string; shipments?: Shipment[]; problem?: string; refundedCents?: number;
};

const escape = (text: string) => text.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export function composeEmail(kind: EmailKind, order: EmailOrder, appUrl: string | null, env: Record<string, string | undefined> = process.env) {
  const link = appUrl ? orderUrl(appUrl, order.id, env) : null;
  const greeting = order.name ? `Hello ${order.name.split(" ")[0]},` : "Hello,";
  const lines: string[] = [greeting, ""];
  let subject: string;
  if (kind === "confirmed") {
    subject = `Your print order ${order.reference} is confirmed`;
    lines.push(`Thank you for your order. We have received your payment of ${formatCents(order.totalCents, order.currency)} for ${order.description}.`,
      "We will email you again when it ships.",
      `As thanks, your daily illustrations have started again: you can make ${illustrationsPerVisitorPerDay} more in the studio today.`);
  } else if (kind === "digital") {
    subject = `Your map ${order.reference} is ready to download`;
    lines.push(`Thank you for your order. We have received your payment of ${formatCents(order.totalCents, order.currency)} for ${order.description}.`,
      link ? `Download the full-resolution JPEG and PNG, without the watermark, from your order page: ${link}` : "Download the full-resolution JPEG and PNG from your order page.",
      "The link keeps working, so keep this email. You may use the file for personal and commercial projects, as our terms describe.",
      `As thanks, your daily illustrations have started again: you can make ${illustrationsPerVisitorPerDay} more in the studio today.`);
  } else if (kind === "shipped") {
    subject = `Your print order ${order.reference} has shipped`;
    lines.push(`${order.description} is on its way.`);
    for (const shipment of order.shipments ?? []) {
      const tracking = shipment.trackingNumber ? `tracking number ${shipment.trackingNumber}` : "no tracking number yet";
      lines.push(`${carrierLabel(shipment.carrier, shipment.service)}: ${tracking}${trackingFor(shipment) ? ` (${trackingFor(shipment)})` : ""}`);
    }
  } else if (kind === "refunded") {
    subject = `Your order ${order.reference} has been cancelled and refunded`;
    lines.push(`We have cancelled ${order.description} and refunded ${formatCents(order.refundedCents ?? order.totalCents, order.currency)} to your original payment method.`,
      "Refunds usually appear within 5–10 business days.");
  } else {
    subject = `A problem with your print order ${order.reference}`;
    lines.push(`We could not complete ${order.description}. ${order.problem ?? ""}`.trim(),
      "Reply to this email and we will put it right or refund you.");
  }
  if (link) lines.push("", `Order status: ${link}`);
  if (appUrl && order.to) lines.push(`All your maps and orders: ${appUrl}/account (sign in with ${order.to})`);
  lines.push("", `Order ${order.reference}`, "Worldbuilder Maps");
  const text = lines.join("\n");
  const html = lines.map(line => line ? `<p>${escape(line).replace(/(https?:\/\/[^\s)]+)/g, '<a href="$1">$1</a>')}</p>` : "").join("\n");
  return { subject, text, html };
}

export async function deliver(env: Record<string, string | undefined>, payload: Record<string, unknown>, idempotencyKey: string) {
  const base = env.COMMERCE_MODE?.trim() === "test" && env.RESEND_API_BASE ? env.RESEND_API_BASE.replace(/\/$/, "") : "https://api.resend.com";
  const response = await fetch(`${base}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY?.trim()}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => null) as { id?: string; message?: string } | null;
  if (!response.ok) throw new Error(`HTTP ${response.status} ${body?.message ?? ""}`.trim());
  return body?.id ?? null;
}

// Tells the operator (ADMIN_EMAIL) that an order needs attention. Never throws; not deduplicated, so it is
// only called when an order changes into the state it reports.
export async function sendAdminAlert(order: { id: string; reference: string }, headline: string, details: string[],
  env: Record<string, string | undefined> = process.env) {
  const to = env.ADMIN_EMAIL?.trim(), from = env.EMAIL_FROM?.trim();
  console.warn(`[alert] ${order.reference}: ${headline}`);
  if (!to || !from || !env.RESEND_API_KEY?.trim()) return "skipped";
  const appUrl = env.PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  const lines = [headline, "", ...details, ...(appUrl ? ["", `${appUrl}/admin/orders/${order.id}`] : [])];
  try {
    await deliver(env, { from, to: [to], subject: `[Worldbuilder Maps] ${order.reference}: ${headline}`, text: lines.join("\n") },
      `alert-${order.id}-${createHash("sha256").update(headline + details.join("|")).digest("hex").slice(0, 16)}`);
    return "sent";
  } catch (error) {
    console.error(`[alert] ${order.reference} email failed`, error instanceof Error ? error.message : error);
    return "failed";
  }
}

export async function sendOrderEmail(kind: EmailKind, order: EmailOrder, env: Record<string, string | undefined> = process.env) {
  if (!await reserveEmail(order.id, kind)) return "duplicate";
  const key = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!order.to || !key || !from) {
    console.warn(`[email] ${kind} for ${order.reference} skipped: ${!order.to ? "no customer email" : "RESEND_API_KEY or EMAIL_FROM is not set"}`);
    await finishEmail(order.id, kind, "skipped");
    return "skipped";
  }
  const message = composeEmail(kind, order, env.PUBLIC_APP_URL?.trim().replace(/\/$/, "") || null, env);
  try {
    const id = await deliver(env, { from, to: [order.to], subject: message.subject, text: message.text, html: message.html,
      reply_to: env.EMAIL_REPLY_TO?.trim() || undefined }, `${order.id}-${kind}`);
    await finishEmail(order.id, kind, "sent", id);
    return "sent";
  } catch (error) {
    console.error(`[email] ${kind} for ${order.reference} failed`, error instanceof Error ? error.message : error);
    await finishEmail(order.id, kind, "failed");
    return "failed";
  }
}

// Sends a sign-in code. Throws when email is not configured or the provider refuses it.
export async function sendSignInCode(to: string, message: { subject: string; text: string; html: string },
  env: Record<string, string | undefined> = process.env) {
  const from = env.EMAIL_FROM?.trim();
  if (!from || !env.RESEND_API_KEY?.trim()) throw new Error("Email is not configured (RESEND_API_KEY and EMAIL_FROM).");
  return deliver(env, { from, to: [to], subject: message.subject, text: message.text, html: message.html,
    reply_to: env.EMAIL_REPLY_TO?.trim() || undefined }, `sign-in-${createHash("sha256").update(to + message.subject + Date.now()).digest("hex").slice(0, 24)}`);
}

// Sends a contact-form message into the shop's inbox (/admin/inbox), from contact-form@ on the sending
// domain with Reply-To set to the sender, so a reply from the inbox goes to them. Without an inbox
// address it goes to ADMIN_EMAIL instead.
export async function sendFeedback(message: { id: string; name: string | null; email: string; category?: string | null; orderReference: string | null; message: string },
  env: Record<string, string | undefined> = process.env) {
  const from = env.EMAIL_FROM?.trim();
  const inbox = inboxAddress(env);
  const to = inbox ?? env.ADMIN_EMAIL?.trim();
  if (!to || !from || !env.RESEND_API_KEY?.trim()) return "skipped" as const;
  const domain = inbox?.split("@")[1];
  const sender = message.name ? `${message.name} <${message.email}>` : message.email;
  const label = categoryLabel((message.category ?? null) as FeedbackCategory | null);
  const lines = [`From: ${sender}`, ...(label ? [`Topic: ${label}`] : []), ...(message.orderReference ? [`Order: ${message.orderReference}`] : []), "", message.message];
  const topic = message.orderReference ? `about ${message.orderReference}` : `from ${message.name ?? message.email}`;
  try {
    await deliver(env, { from: domain ? `Worldbuilder Maps contact form <contact-form@${domain}>` : from, to: [to], reply_to: message.email,
      subject: `${label ? `${label}: m` : "M"}essage ${topic}`, text: lines.join("\n") }, `feedback-${message.id}`);
    return "sent" as const;
  } catch (error) {
    console.error(`[feedback] ${message.id} email failed`, error instanceof Error ? error.message : error);
    return "failed" as const;
  }
}

// Tells ADMIN_EMAIL that an email arrived in the inbox: sender and subject only, with a link to read it.
export async function sendInboxAlert(email: { id: string; from: string; subject: string }, env: Record<string, string | undefined> = process.env) {
  const to = env.ADMIN_EMAIL?.trim(), from = env.EMAIL_FROM?.trim();
  if (!to || !from || !env.RESEND_API_KEY?.trim()) return "skipped" as const;
  const appUrl = env.PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  const text = [`From: ${email.from}`, `Subject: ${email.subject}`, "", `Read and reply in the inbox${appUrl ? `: ${appUrl}/admin/inbox` : " (/admin/inbox)"}.`].join("\n");
  try {
    await deliver(env, { from, to: [to], subject: `[Worldbuilder Maps] New email from ${email.from}`, text }, `inbox-received-${email.id}`);
    return "sent" as const;
  } catch (error) {
    console.error(`[inbox] alert for ${email.id} failed`, error instanceof Error ? error.message : error);
    return "failed" as const;
  }
}
