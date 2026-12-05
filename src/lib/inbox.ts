// The shop's email inbox, kept by Resend (Inboxes API). Customer replies to order emails and messages
// from the contact form arrive here; /admin/inbox reads and answers them. The inbox is the address in
// INBOX_ADDRESS, or else the address of EMAIL_FROM. Reading threads needs a full-access RESEND_API_KEY;
// a sending-only key can reply but not list.

export class InboxUnavailable extends Error {}

export const inboxFolders = ["inbox", "archive", "sent", "spam", "trash"] as const;
export type InboxFolder = (typeof inboxFolders)[number];
export type MoveFolder = Exclude<InboxFolder, "sent">;

export type InboxThread = {
  id: string; subject: string | null; from: string | null; to: string[]; email_count: number;
  has_attachment: boolean; read: boolean; received_at: string; folder: InboxFolder;
};
export type InboxMessage = {
  id: string; direction: "inbound" | "outbound"; from: string; to: string[]; cc: string[]; reply_to: string[];
  subject: string | null; html: string | null; text: string | null; attachments: { id: string; filename: string | null; size: number | null }[];
  read: boolean; received_at: string;
};

export function inboxAddress(env: Record<string, string | undefined> = process.env) {
  const configured = env.INBOX_ADDRESS?.trim() || env.EMAIL_FROM?.trim() || "";
  return /<([^>]+)>/.exec(configured)?.[1]?.trim().toLowerCase() || (configured.includes("@") ? configured.toLowerCase() : null);
}

function base(env: Record<string, string | undefined>) {
  return env.COMMERCE_MODE?.trim() === "test" && env.RESEND_API_BASE ? env.RESEND_API_BASE.replace(/\/$/, "") : "https://api.resend.com";
}

async function call<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}, env: Record<string, string | undefined> = process.env): Promise<T> {
  const key = env.RESEND_API_KEY?.trim();
  const address = inboxAddress(env);
  if (!key || !address) throw new InboxUnavailable("Set RESEND_API_KEY and EMAIL_FROM (or INBOX_ADDRESS) to use the inbox.");
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  const response = await fetch(`${base(env)}/inboxes/${encodeURIComponent(address)}${path}`, {
    ...init, headers, signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => null) as (T & { name?: string; message?: string }) | null;
  if (response.ok && body) return body;
  if (response.status === 401 && body?.name === "restricted_api_key")
    throw new InboxUnavailable("The Resend API key can only send email. Give RESEND_API_KEY full access in Resend to read the inbox.");
  if (response.status === 404) throw new InboxUnavailable(`Resend has no inbox for ${address}. Create it in Resend, or set INBOX_ADDRESS.`);
  throw new Error(`Resend inbox request returned HTTP ${response.status}${body?.message ? `: ${body.message}` : ""}`);
}

export async function listThreads(folder: InboxFolder, after?: string, env?: Record<string, string | undefined>) {
  const query = new URLSearchParams({ folders: folder, limit: "50", ...(after ? { after } : {}) });
  return call<{ data: InboxThread[]; has_more: boolean }>(`/threads?${query}`, {}, env);
}

export async function unreadCount(env?: Record<string, string | undefined>) {
  const query = new URLSearchParams({ folders: "inbox", read: "false", limit: "100" });
  const { data, has_more } = await call<{ data: InboxThread[]; has_more: boolean }>(`/threads?${query}`, {}, env);
  return { count: data.length, more: has_more };
}

export async function threadEmails(threadId: string, env?: Record<string, string | undefined>) {
  const emails: InboxMessage[] = [];
  let after: string | undefined;
  for (let page = 0; page < 5; page++) {
    const query = new URLSearchParams({ limit: "50", ...(after ? { after } : {}) });
    const { data, has_more } = await call<{ data: InboxMessage[]; has_more: boolean }>(`/threads/${encodeURIComponent(threadId)}/emails?${query}`, {}, env);
    emails.push(...data);
    if (!has_more || !data.length) break;
    after = data[data.length - 1].id;
  }
  return emails;
}

export async function updateThread(threadId: string, change: { read?: boolean; folder?: MoveFolder }, env?: Record<string, string | undefined>) {
  return call(`/threads/${encodeURIComponent(threadId)}`, { method: "PATCH", body: JSON.stringify(change) }, env);
}

// Replies from the inbox address to the email's Reply-To (or sender), threaded by Resend.
export async function replyToEmail(threadId: string, emailId: string, text: string, requestId: string, env?: Record<string, string | undefined>) {
  return call<{ id: string }>(`/threads/${encodeURIComponent(threadId)}/emails/${encodeURIComponent(emailId)}/reply`,
    { method: "POST", body: JSON.stringify({ text }), idempotencyKey: `admin-reply/${requestId}` }, env);
}

// Starts a new conversation from the inbox address: a draft, then sending it (Resend has no direct "new
// email" call for inboxes). Both steps carry an idempotency key from requestId, so a retried click
// reuses the same draft and sends it once.
export async function sendNewEmail(message: { to: string; subject: string; text: string }, requestId: string, env?: Record<string, string | undefined>) {
  const draft = await call<{ id: string }>("/drafts", {
    method: "POST", body: JSON.stringify({ to: [message.to], subject: message.subject, text: message.text }), idempotencyKey: `admin-new-draft/${requestId}`,
  }, env);
  return call<{ id: string }>(`/drafts/${encodeURIComponent(draft.id)}/send`, { method: "POST", body: "{}", idempotencyKey: `admin-new-send/${requestId}` }, env);
}

// One plain email address, as typed in the admin's To field.
export function singleAddress(value: unknown) {
  const address = typeof value === "string" ? value.trim() : "";
  return address.length <= 254 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(address) ? address : null;
}

// Emails are shown as plain text only: their HTML is never rendered in the admin.
export function plainText(message: Pick<InboxMessage, "text" | "html">) {
  if (message.text?.trim()) return message.text;
  return (message.html ?? "")
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n").trim();
}
