import { formatCents } from "./pricing.ts";
import { finishEmail, reserveEmail, type Shipment } from "./storage.ts";

// Customer emails through Resend (https://resend.com/docs/api-reference/emails/send-email).
// Needs RESEND_API_KEY and EMAIL_FROM; without them each email is recorded as skipped and logged.
// Every kind is sent at most once per order (map_order_emails).

export type EmailKind = "confirmed" | "shipped" | "problem";
export type EmailOrder = {
  id: string; reference: string; to: string | null; name: string | null; totalCents: number; currency: string;
  description: string; shipments?: Shipment[]; problem?: string;
};

const escape = (text: string) => text.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export function composeEmail(kind: EmailKind, order: EmailOrder, appUrl: string | null) {
  const link = appUrl ? `${appUrl}/order/${order.id}` : null;
  const greeting = order.name ? `Hello ${order.name.split(" ")[0]},` : "Hello,";
  const lines: string[] = [greeting, ""];
  let subject: string;
  if (kind === "confirmed") {
    subject = `Your print order ${order.reference} is confirmed`;
    lines.push(`Thank you for your order. We have received your payment of ${formatCents(order.totalCents, order.currency)} for ${order.description}.`,
      "We will email you again when it ships.");
  } else if (kind === "shipped") {
    subject = `Your print order ${order.reference} has shipped`;
    lines.push(`${order.description} is on its way.`);
    for (const shipment of order.shipments ?? []) {
      const carrier = [shipment.carrier, shipment.service].filter(Boolean).join(" ");
      const tracking = shipment.trackingNumber ? `tracking number ${shipment.trackingNumber}` : "no tracking number yet";
      lines.push(`${carrier || "Carrier"}: ${tracking}${shipment.trackingUrl ? ` (${shipment.trackingUrl})` : ""}`);
    }
  } else {
    subject = `A problem with your print order ${order.reference}`;
    lines.push(`We could not complete ${order.description}. ${order.problem ?? ""}`.trim(),
      "Reply to this email and we will put it right or refund you.");
  }
  if (link) lines.push("", `Order status: ${link}`);
  lines.push("", `Order ${order.reference}`, "Map Maker Atelier");
  const text = lines.join("\n");
  const html = lines.map(line => line ? `<p>${escape(line).replace(/(https?:\/\/[^\s)]+)/g, '<a href="$1">$1</a>')}</p>` : "").join("\n");
  return { subject, text, html };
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
  const base = env.COMMERCE_MODE?.trim() === "test" && env.RESEND_API_BASE ? env.RESEND_API_BASE.replace(/\/$/, "") : "https://api.resend.com";
  const message = composeEmail(kind, order, env.PUBLIC_APP_URL?.trim().replace(/\/$/, "") || null);
  try {
    const response = await fetch(`${base}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `${order.id}-${kind}` },
      body: JSON.stringify({ from, to: [order.to], subject: message.subject, text: message.text, html: message.html,
        reply_to: env.EMAIL_REPLY_TO?.trim() || undefined }),
      signal: AbortSignal.timeout(10000),
    });
    const body = await response.json().catch(() => null) as { id?: string; message?: string } | null;
    if (!response.ok) throw new Error(`HTTP ${response.status} ${body?.message ?? ""}`.trim());
    await finishEmail(order.id, kind, "sent", body?.id ?? null);
    return "sent";
  } catch (error) {
    console.error(`[email] ${kind} for ${order.reference} failed`, error instanceof Error ? error.message : error);
    await finishEmail(order.id, kind, "failed");
    return "failed";
  }
}
