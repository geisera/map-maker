// Turns order events and email records into plain-language history entries for the admin.
// Kept free of imports so it can be unit tested directly.

export type HistoryEvent = { id: number; kind: string; detail: Record<string, unknown>; created_at: string };
export type HistoryEmail = { kind: string; status: string; created_at: string };
export type Tone = "neutral" | "success" | "warn" | "error";
export type HistoryEntry = { key: string; at: string; title: string; lines: string[]; tone: Tone; facts: [string, string][] };

const usd = (cents: unknown) => typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "—";
const text = (value: unknown) => value === null || value === undefined || value === "" ? "" : String(value);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const statusWords: Record<string, string> = {
  queued: "queued", on_hold: "on hold", submitted: "sent to Prodigi", in_production: "in production",
  shipped: "shipped", cancelled: "cancelled", failed: "failed", not_started: "not started", delivered: "delivered (digital file)",
};
const by = (detail: Record<string, unknown>) => detail.by ? ` by ${text(detail.by)}` : "";
const megabytes = (bytes: unknown) => typeof bytes === "number" ? `${(bytes / 1_000_000).toFixed(1)} MB` : "";
const list = (value: unknown) => Array.isArray(value) ? value.map(text).filter(Boolean) : [];

// Any detail not explained by a sentence is still shown, as readable label/value pairs.
const label = (key: string) => key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, char => char.toUpperCase());
function facts(detail: Record<string, unknown>, shown: string[]): [string, string][] {
  return Object.entries(detail).filter(([key, value]) => !shown.includes(key) && value !== null && value !== undefined && value !== "")
    .map(([key, value]) => [label(key), key.endsWith("Cents") ? usd(value) : typeof value === "object" ? JSON.stringify(value) : String(value)]);
}

export function describeEvent(event: HistoryEvent): HistoryEntry {
  const d = event.detail ?? {};
  const base = { key: `event-${event.id}`, at: event.created_at };
  const entry = (title: string, lines: string[], tone: Tone, shown: string[] = []) =>
    ({ ...base, title, lines: lines.filter(Boolean), tone, facts: facts(d, shown) });
  switch (event.kind) {
    case "paid":
      return entry("Payment received", ["Stripe confirmed the payment and the order joined the print queue."], "success", ["stripe_session"]);
    case "print_file":
      return entry("Print file made", [`${text(d.width)} × ${text(d.height)} px at 300 dpi${d.bytes ? `, ${megabytes(d.bytes)}` : ""}.`], "neutral",
        ["width", "height", "bytes", "key", "md5"]);
    case "packing_slip":
      return entry("Packing slip made", ["A Map Charter for this order was attached to the Prodigi order."], "neutral", ["key"]);
    case "packing_slip_failed":
      return entry("Packing slip not made", ["The order went to Prodigi without its own slip.", text(d.error)], "warn", ["error"]);
    case "on_hold": {
      const lines = [text(d.reason)];
      if (typeof d.quotedItemsCents === "number")
        lines.push(`Prints ${usd(d.quotedItemsCents)} → ${usd(d.currentItemsCents)}, shipping ${usd(d.quotedShippingCents)} → ${usd(d.currentShippingCents)}.`);
      return entry("Put on hold", lines, "warn", ["reason", "quotedItemsCents", "currentItemsCents", "quotedShippingCents", "currentShippingCents"]);
    }
    case "released":
      return entry("Released", [d.acceptPriceRise ? `Sent on at Prodigi's current price${by(d)}.` : `Put back in the queue${by(d)}.`, text(d.reason)], "neutral",
        ["by", "acceptPriceRise", "reason"]);
    case "price_rise_accepted":
      return entry("Higher price accepted", [`Prodigi's cost ${usd(d.quotedCents)} at quote → ${usd(d.currentCents)} now.`], "warn", ["quotedCents", "currentCents"]);
    case "submitted": {
      const issues = list(d.issues);
      return entry("Sent to Prodigi", [`Prodigi order ${text(d.prodigiOrderId)}${d.outcome === "AlreadyExists" ? " (already existed)" : ""}.`,
        issues.length ? `Issues: ${issues.join("; ")}` : ""], issues.length ? "warn" : "success", ["prodigiOrderId", "outcome", "issues"]);
    }
    case "status": {
      const issues = list(d.issues);
      const shipments = typeof d.shipments === "number" && d.shipments > 0 ? ` ${plural(d.shipments, "shipment")}.` : "";
      return entry(`Prodigi: ${statusWords[text(d.status)] ?? text(d.status)}`, [shipments.trim(), issues.length ? `Issues: ${issues.join("; ")}` : ""],
        d.status === "shipped" ? "success" : d.status === "cancelled" || issues.length ? "warn" : "neutral", ["status", "shipments", "issues"]);
    }
    case "refreshed":
      return entry("Refreshed from Prodigi", [`Status: ${statusWords[text(d.status)] ?? text(d.status)}${by(d)}.`], "neutral", ["status", "by"]);
    case "failed":
      return entry("Sending failed", [`Gave up after ${plural(Number(d.attempts) || 0, "attempt")}.`, text(d.error)], "error", ["attempts", "error"]);
    case "prodigi_cancel":
      return entry(d.cancelled ? "Cancelled at Prodigi" : "Prodigi refused to cancel",
        [d.cancelled ? `Prodigi cancelled its order${by(d)}.` : `Prodigi answered ${text(d.outcome)}; nothing was refunded.`], d.cancelled ? "neutral" : "error",
        ["cancelled", "outcome", "by"]);
    case "cancelled":
      return entry("Order cancelled", [`Fulfilment stopped${by(d)}.`], "warn", ["by"]);
    case "refund":
      return entry("Refunded", [`${usd(d.amountCents)} refunded through Stripe${by(d)} (${text(d.status)}).`], "neutral", ["amountCents", "status", "by", "refundId"]);
    case "refund_total":
      return entry("Refund recorded from Stripe", [`Stripe now shows ${usd(d.amountRefundedCents)} refunded in total.`], "warn", ["amountRefundedCents", "source"]);
    case "dispute":
      return entry("Payment disputed", [d.reason ? `Reason: ${text(d.reason).replace(/_/g, " ")}.` : "No reason given.", "Respond in the Stripe dashboard."], "error", ["reason"]);
    default:
      return entry(label(event.kind), [], "neutral");
  }
}

const emailTitles: Record<string, string> = { confirmed: "Order confirmation", shipped: "Shipped notice", problem: "Problem notice", refunded: "Refund notice", digital: "Digital file email" };
const emailStatus: Record<string, [string, Tone]> = {
  sent: ["Sent to the customer.", "neutral"], sending: ["Sending…", "neutral"],
  skipped: ["Not sent: email is not configured or there is no address.", "warn"], failed: ["Not sent: the email service refused it.", "error"],
};

export function describeEmail(email: HistoryEmail): HistoryEntry {
  const [line, tone] = emailStatus[email.status] ?? [email.status, "neutral" as Tone];
  return { key: `email-${email.kind}`, at: email.created_at, title: `${emailTitles[email.kind] ?? label(email.kind)} email`, lines: [line], tone, facts: [] };
}

// Events and emails together, newest first.
export function history(events: HistoryEvent[], emails: HistoryEmail[]) {
  return [...events.map(describeEvent), ...emails.map(describeEmail)].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
