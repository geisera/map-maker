import { normalizeEmail } from "./accounts.ts";

// Contact form rules, shared by the page and the route.
export const maxMessageLength = 5000;
export const maxMessagesPerClientPerHour = 5;
export const orderReferencePattern = /^MMA-[0-9A-F]{12}$/;

// The optional topic of a message. Help with an order needs the order number.
export const feedbackCategories = [
  { value: "general", label: "General question" },
  { value: "order", label: "Help with an order" },
  { value: "studio", label: "Help with the studio or my map" },
  { value: "feedback", label: "Review or feedback" },
  { value: "other", label: "Something else" },
] as const;
export type FeedbackCategory = (typeof feedbackCategories)[number]["value"];
export const categoryLabel = (category: FeedbackCategory | null) => feedbackCategories.find(item => item.value === category)?.label ?? null;

export type FeedbackInput = { name: string | null; email: string; category: FeedbackCategory | null; orderReference: string | null; message: string };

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
  const chosen = text(value.category);
  const category = feedbackCategories.find(item => item.value === chosen)?.value ?? null;
  if (chosen && !category) return { error: "Choose a topic from the list, or leave it blank." };
  const reference = text(value.orderReference).toUpperCase();
  if (category === "order" && !reference) return { error: "Enter your order number so we can find your order. It's on your packing slip and order emails." };
  if (reference && !orderReferencePattern.test(reference))
    return { error: category === "order" ? "Order numbers look like MMA-1A2B3C4D5E6F." : "Order numbers look like MMA-1A2B3C4D5E6F. Leave it blank if you don't have one." };
  return { name, email, category, orderReference: reference || null, message };
}
