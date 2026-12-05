"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, PaperClipIcon, PencilSquareIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, Field, Input, Segmented, Textarea, cx } from "@/components/ui";
import { when } from "./format";

// The shop's email inbox: customer replies to order emails and contact-form messages. Threads on the
// left, the open thread on the right (one at a time on phones). Emails are shown as plain text.
// ?to=…&subject=… (from a customer's email on an order) opens a new email to them, ready to write.

type Folder = "inbox" | "archive" | "sent" | "spam" | "trash";
type Thread = { id: string; subject: string | null; from: string | null; to: string[]; email_count: number; has_attachment: boolean; read: boolean; received_at: string; folder: Folder };
type Email = { id: string; direction: "inbound" | "outbound"; from: string; to: string[]; cc: string[]; replyTo: string[]; subject: string | null;
  receivedAt: string; body: string; attachments: { filename: string | null; size: number | null }[] };

const folders: { value: Folder; label: string }[] = [
  { value: "inbox", label: "Inbox" }, { value: "archive", label: "Archive" }, { value: "sent", label: "Sent" },
  { value: "spam", label: "Spam" }, { value: "trash", label: "Trash" },
];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? "The inbox could not be reached.");
  return body as T;
}

const name = (address: string | null) => (address ?? "").replace(/\s*<[^>]+>\s*$/, "").replace(/^"|"$/g, "") || address || "Unknown sender";

type Draft = { to: string; subject: string; text: string };

export function AdminInbox() {
  const router = useRouter();
  const search = useSearchParams();
  const [folder, setFolder] = useState<Folder>("inbox");
  const [compose, setCompose] = useState<Draft | null>(() => search.get("to") || search.get("compose") !== null
    ? { to: search.get("to") ?? "", subject: search.get("subject") ?? "", text: "" } : null);
  const composeId = useRef<string | null>(null);
  const [list, setList] = useState<{ address: string; threads: Thread[]; more: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [emails, setEmails] = useState<Email[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  // One id per reply being written, so a retried click sends it once. Made when first needed (never while rendering).
  const requestId = useRef<string | null>(null);

  const load = useCallback(async (which: Folder) => {
    try {
      const body = await api<{ address: string; threads: Thread[]; more: boolean }>(`/api/admin/inbox?folder=${which}`);
      setList(body); setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "The inbox could not be reached."); }
  }, []);

  useEffect(() => {
    let live = true;
    api<{ address: string; threads: Thread[]; more: boolean }>(`/api/admin/inbox?folder=${folder}`)
      .then(body => { if (live) { setList(body); setError(""); } })
      .catch(err => live && setError(err instanceof Error ? err.message : "The inbox could not be reached."));
    return () => { live = false; };
  }, [folder]);

  const open = list?.threads.find(thread => thread.id === openId) ?? null;

  function newEmail(draft: Draft | null) {
    setCompose(draft); composeId.current = null; setNotice(""); setError("");
    if (draft) setOpenId(null);
    // The address and subject from an order link are used once; a reload doesn't reopen them.
    if (search.size) router.replace("/admin/inbox", { scroll: false });
  }

  async function sendNew() {
    if (!compose) return;
    setBusy(true); setError("");
    try {
      composeId.current ??= crypto.randomUUID();
      await api("/api/admin/inbox/send", { method: "POST", body: JSON.stringify({ ...compose, requestId: composeId.current }) });
      const to = compose.to.trim();
      newEmail(null);
      setNotice(`Email sent to ${to}.`);
      if (folder === "sent") await load("sent"); else setFolder("sent");
    } catch (err) { setError(err instanceof Error ? err.message : "The email was not sent."); }
    setBusy(false);
  }

  async function show(thread: Thread) {
    setCompose(null); composeId.current = null;
    setOpenId(thread.id); setEmails(null); setReply(""); setNotice(""); requestId.current = null;
    try {
      const body = await api<{ emails: Email[] }>(`/api/admin/inbox/threads/${thread.id}`);
      setEmails(body.emails);
      if (!thread.read) {
        await api(`/api/admin/inbox/threads/${thread.id}`, { method: "PATCH", body: JSON.stringify({ read: true }) });
        setList(current => current && { ...current, threads: current.threads.map(item => item.id === thread.id ? { ...item, read: true } : item) });
      }
    } catch (err) { setError(err instanceof Error ? err.message : "The thread could not be opened."); }
  }

  async function change(update: { read?: boolean; folder?: Exclude<Folder, "sent"> }, message: string) {
    if (!open) return;
    setBusy(true);
    try {
      await api(`/api/admin/inbox/threads/${open.id}`, { method: "PATCH", body: JSON.stringify(update) });
      if (update.folder) setOpenId(null);
      setNotice(message);
      await load(folder);
    } catch (err) { setError(err instanceof Error ? err.message : "The thread could not be changed."); }
    setBusy(false);
  }

  // Replies go to the newest email from the customer, or the newest email if there is none.
  const replyTarget = emails ? [...emails].reverse().find(email => email.direction === "inbound") ?? emails[emails.length - 1] : null;

  async function send() {
    if (!open || !replyTarget || !reply.trim()) return;
    setBusy(true); setError("");
    try {
      requestId.current ??= crypto.randomUUID();
      await api(`/api/admin/inbox/threads/${open.id}/reply`, { method: "POST", body: JSON.stringify({ emailId: replyTarget.id, text: reply, requestId: requestId.current }) });
      setReply(""); requestId.current = null; setNotice("Reply sent.");
      const body = await api<{ emails: Email[] }>(`/api/admin/inbox/threads/${open.id}`);
      setEmails(body.emails);
    } catch (err) { setError(err instanceof Error ? err.message : "The reply was not sent."); }
    setBusy(false);
  }

  return <section aria-labelledby="inbox-title" className="space-y-6">
    <Link href="/admin" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeftIcon aria-hidden="true" className="size-4" /> All orders</Link>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 id="inbox-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Inbox</h1>
        {list && <p className="mt-1 text-sm text-muted">{list.address}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Folders" options={folders} value={folder} onChange={value => { setFolder(value); setOpenId(null); setNotice(""); }} />
        <Button variant="primary" onClick={() => newEmail({ to: "", subject: "", text: "" })}><PencilSquareIcon aria-hidden="true" className="size-4" /> New email</Button>
      </div>
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {notice && <Alert tone="success" role="status">{notice}</Alert>}

    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <nav aria-label="Conversations" className={cx("overflow-hidden rounded-lg bg-surface shadow-xs ring-1 ring-line", (open || compose) && "hidden lg:block")}>
        {!list && !error && <p role="status" className="p-4 text-sm text-muted">Loading…</p>}
        {list && !list.threads.length && <p className="p-4 text-sm text-muted">Nothing here.</p>}
        <ul className="divide-y divide-line">
          {list?.threads.map(thread => <li key={thread.id}>
            <button type="button" onClick={() => void show(thread)} aria-current={thread.id === openId ? "true" : undefined}
              className={cx("block w-full px-4 py-3 text-left hover:bg-well focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent", thread.id === openId && "bg-well")}>
              <span className="flex items-baseline justify-between gap-3">
                <span className={cx("truncate text-sm text-ink", !thread.read && "font-semibold")}>
                  {!thread.read && <span className="sr-only">Unread: </span>}{folder === "sent" ? `To ${thread.to.map(name).join(", ")}` : name(thread.from)}
                </span>
                <span className="shrink-0 text-xs text-muted">{when(thread.received_at)}</span>
              </span>
              <span className={cx("mt-0.5 flex items-center gap-1 truncate text-sm", thread.read ? "text-muted" : "text-ink")}>
                {!thread.read && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />}
                <span className="truncate">{thread.subject || "(no subject)"}</span>
                {thread.email_count > 1 && <span className="shrink-0 text-xs text-muted">· {thread.email_count}</span>}
                {thread.has_attachment && <PaperClipIcon aria-label="Has attachments" className="size-4 shrink-0 text-muted" />}
              </span>
            </button>
          </li>)}
        </ul>
      </nav>

      {compose && <section aria-labelledby="compose-title" className="min-w-0 rounded-lg bg-surface p-5 shadow-xs ring-1 ring-line">
        <button type="button" onClick={() => newEmail(null)} className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-accent lg:hidden">
          <ArrowLeftIcon aria-hidden="true" className="size-4" /> Conversations</button>
        <h2 id="compose-title" className="text-lg font-semibold text-ink">New email</h2>
        <p className="mt-1 text-sm text-muted">From {list?.address ?? "the inbox"}. Replies come back here.</p>
        <form className="mt-5 space-y-4" onSubmit={event => { event.preventDefault(); void sendNew(); }}>
          <Field id="compose-to" label="To">
            <Input id="compose-to" type="email" autoComplete="off" value={compose.to} onChange={event => setCompose({ ...compose, to: event.target.value })} required />
          </Field>
          <Field id="compose-subject" label="Subject">
            <Input id="compose-subject" maxLength={200} value={compose.subject} onChange={event => setCompose({ ...compose, subject: event.target.value })} required />
          </Field>
          <Field id="compose-text" label="Message">
            <Textarea id="compose-text" rows={10} autoFocus={!!compose.to} value={compose.text} onChange={event => setCompose({ ...compose, text: event.target.value })} required />
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary" disabled={busy || !compose.to.trim() || !compose.subject.trim() || !compose.text.trim()}>{busy ? "Sending…" : "Send email"}</Button>
            <Button disabled={busy} onClick={() => newEmail(null)}>Discard</Button>
          </div>
        </form>
      </section>}

      <article aria-label="Conversation" className={cx("min-w-0 rounded-lg bg-surface p-5 shadow-xs ring-1 ring-line", (!open || compose) && "hidden", !open && !compose && "lg:block")}>
        {!open && <p className="text-sm text-muted">Choose a conversation.</p>}
        {open && <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <button type="button" onClick={() => setOpenId(null)} className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-accent lg:hidden">
                <ArrowLeftIcon aria-hidden="true" className="size-4" /> Conversations</button>
              <h2 className="text-lg font-semibold text-ink break-words">{open.subject || "(no subject)"}</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {open.folder !== "archive" && open.folder !== "sent" && <Button disabled={busy} onClick={() => void change({ folder: "archive" }, "Archived.")}>Archive</Button>}
              {(open.folder === "archive" || open.folder === "spam" || open.folder === "trash") && <Button disabled={busy} onClick={() => void change({ folder: "inbox" }, "Moved to the inbox.")}>Move to inbox</Button>}
              <Button disabled={busy} onClick={() => void change({ read: false }, "Marked unread.")}>Mark unread</Button>
              {open.folder !== "spam" && open.folder !== "sent" && <Button disabled={busy} onClick={() => void change({ folder: "spam" }, "Moved to spam.")}>Spam</Button>}
              {open.folder !== "trash" && <Button variant="soft" disabled={busy} onClick={() => void change({ folder: "trash" }, "Moved to the trash. It is deleted after 30 days.")}>Delete</Button>}
            </div>
          </div>
          {!emails && <p role="status" className="mt-6 text-sm text-muted">Loading…</p>}
          <ol className="mt-6 space-y-5">
            {emails?.map(email => <li key={email.id} className={cx("rounded-md p-4 ring-1 ring-line", email.direction === "outbound" ? "bg-primary/5" : "bg-well")}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <p className="font-medium text-ink">{email.direction === "outbound" ? "You" : email.from}
                  {email.direction === "inbound" && email.replyTo.length > 0 && !email.replyTo.includes(email.from) &&
                    <span className="font-normal text-muted"> · replies go to {email.replyTo.join(", ")}</span>}</p>
                <p className="text-xs text-muted">{when(email.receivedAt)}</p>
              </div>
              <p className="mt-0.5 text-xs text-muted">To {email.to.join(", ")}{email.cc.length > 0 && ` · Cc ${email.cc.join(", ")}`}</p>
              <div className="mt-3 text-sm/6 whitespace-pre-wrap break-words text-ink">{email.body || <span className="text-muted">(no text)</span>}</div>
              {email.attachments.length > 0 && <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                <PaperClipIcon aria-hidden="true" className="size-4" />
                {email.attachments.map((item, index) => <Badge key={index} tone="neutral">{item.filename ?? "attachment"}</Badge>)}
                <span>(open attachments in Resend)</span></p>}
            </li>)}
          </ol>
          {replyTarget && open.folder !== "trash" && <form className="mt-6 space-y-3" onSubmit={event => { event.preventDefault(); void send(); }}>
            <Field id="inbox-reply" label={`Reply to ${replyTarget.direction === "inbound" ? (replyTarget.replyTo[0] ?? replyTarget.from) : replyTarget.to.join(", ")}`}>
              <Textarea id="inbox-reply" rows={6} value={reply} onChange={event => setReply(event.target.value)} />
            </Field>
            <Button type="submit" variant="primary" disabled={busy || !reply.trim()}>{busy ? "Sending…" : "Send reply"}</Button>
          </form>}
        </>}
      </article>
    </div>
  </section>;
}
