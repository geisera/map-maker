import { normalizeEmail } from "./accounts.ts";

// Contact form rules, shared by the page and the route.
export const maxMessageLength = 5000;
export const maxMessagesPerClientPerHour = 5;
export const orderReferencePattern = /^MMA-[0-9A-F]{12}$/;

export type FeedbackInput = { name: string | null; email: string; orderReference: string | null; message: string };

// Returns the cleaned message, or the first problem with it.
export function parseFeedback(body: unknown): FeedbackInput | { error: string } {
  const value = (body ?? {}) as Record<string, unknown>;
  const text = (field: unknown) => typeof field === "string" ? field.trim() : "";
  const email = normalizeEmail(value.email);
  if (!email) return { error: "Enter a valid email address so we can reply." };
  const message = text(value.message);
  if (!message) return { error: "Write your message." };
  if (message.length > maxMessageLength) return { error: `Keep your message under ${maxMessageLength.toLocaleString("en-US")} characters.` };
  const name = text(value.name).slice(0, 100) || null;
  const reference = text(value.orderReference).toUpperCase();
  if (reference && !orderReferencePattern.test(reference)) return { error: "Order numbers look like MMA-1A2B3C4D5E6F. Leave it blank if you don't have one." };
  return { name, email, orderReference: reference || null, message };
}
