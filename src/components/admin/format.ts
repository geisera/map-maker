import { formatCents } from "@/lib/pricing";

export const statusLabels: Record<string, string> = {
  not_started: "Paid", queued: "Queued", on_hold: "On hold", submitted: "Sent to Prodigi", in_production: "In production",
  shipped: "Shipped", cancelled: "Cancelled", failed: "Failed", delivered: "Digital file",
};
export const statusTone = (status: string): "warn" | "neutral" | "success" | "error" =>
  status === "shipped" || status === "delivered" ? "success" : status === "on_hold" ? "warn" : status === "failed" || status === "cancelled" ? "error" : "neutral";
export const money = (cents: number, currency = "USD") => formatCents(cents, currency);
export const when = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
// With seconds, so steps that happen within a minute still read in order.
export const whenExact = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
