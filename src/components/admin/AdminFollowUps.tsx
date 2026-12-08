"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Checkbox, Field, Input, Panel, Textarea } from "@/components/ui";
import { when } from "./format";

// Follow-up emails: which are on and after how many days, the postal address every one must carry
// (until it is set, due emails are held), and the latest sends.
type Settings = {
  abandoned_order_enabled: boolean; abandoned_order_days: number;
  unfinished_map_enabled: boolean; unfinished_map_days: number;
  review_request_enabled: boolean; review_request_days: number;
  postal_address: string | null;
};
type FollowUp = { id: number; kind: keyof typeof kinds; subject_id: string; email: string; status: string; detail: string | null; created_at: string; sent_at: string | null };

const kinds = {
  abandoned_order: { label: "Abandoned order", after: "after the last studio activity on a saved map with no paid order", max: 60 },
  unfinished_map: { label: "Unfinished map", after: "after a saved map was last changed, if it was never ordered", max: 300 },
  review_request: { label: "Review request", after: "after the print shipped", max: 90 },
} as const;
const tones: Record<string, "success" | "neutral" | "warn" | "error"> = { sent: "success", held: "warn", skipped: "neutral", failed: "error" };

export function AdminFollowUps() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    fetch("/api/admin/marketing", { cache: "no-store" })
      .then(async response => ({ ok: response.ok, body: await response.json().catch(() => ({})) }))
      .then(({ ok, body }) => { if (!current) return; if (!ok) { setError(body.error ?? "Settings could not be loaded."); return; } setSettings(body.settings); setFollowUps(body.followUps); })
      .catch(() => current && setError("Settings could not be loaded."));
    return () => { current = false; };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/admin/marketing", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "Settings were not saved."); return; }
    setSettings(body.settings);
    setNotice("Settings saved. Changes apply from the next daily run.");
  }

  const held = followUps.filter(item => item.status === "held").length;
  return <section aria-labelledby="follow-ups-title" className="space-y-8">
    <div>
      <h1 id="follow-ups-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Follow-up emails</h1>
      <p className="mt-1 text-sm text-muted">Sent once a day, once per map or order, to addresses that gave us their email and haven&apos;t unsubscribed.</p>
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {notice && <Alert tone="success" role="status">{notice}</Alert>}
    {settings && !settings.postal_address && <Alert tone="warning" role="status">
      No follow-up emails are sent until a postal address is set: the law requires one in marketing emails.{held > 0 && ` ${held} waiting.`}</Alert>}

    {settings && <form onSubmit={event => void save(event)} className="space-y-6">
      <Panel title="Emails">
        <div className="divide-y divide-line">
          {(Object.keys(kinds) as (keyof typeof kinds)[]).map(kind => {
            const enabled = `${kind}_enabled` as const, days = `${kind}_days` as const;
            return <div key={kind} className="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-end">
              <Checkbox id={`${kind}-enabled`} checked={settings[enabled]} onChange={event => setSettings({ ...settings, [enabled]: event.target.checked })}
                label={kinds[kind].label} description={`Sent ${settings[days]} day${settings[days] === 1 ? "" : "s"} ${kinds[kind].after}.`} />
              <Field id={`${kind}-days`} label="Days">
                <Input id={`${kind}-days`} type="number" min={1} max={kinds[kind].max} step={1} required value={settings[days]}
                  onChange={event => setSettings({ ...settings, [days]: Number(event.target.value) })} />
              </Field>
            </div>;
          })}
        </div>
      </Panel>
      <Panel title="Postal address" description="Shown at the foot of every follow-up email.">
        <Field id="postal-address" label="Address" hint="Street or PO box, city, state and ZIP, one line each.">
          <Textarea id="postal-address" rows={4} maxLength={300} value={settings.postal_address ?? ""}
            onChange={event => setSettings({ ...settings, postal_address: event.target.value })} />
        </Field>
      </Panel>
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
    </form>}

    <section aria-labelledby="sent-title">
      <h2 id="sent-title" className="text-lg font-semibold text-ink">Latest follow-ups</h2>
      {settings && !followUps.length && <p className="mt-3 text-sm text-muted">None yet.</p>}
      {followUps.length > 0 && <div className="mt-3 overflow-x-auto rounded-lg bg-surface shadow-xs ring-1 ring-line">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead><tr className="text-left text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Email</th><th scope="col" className="px-4 py-3 font-medium">To</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th><th scope="col" className="px-4 py-3 font-medium">When</th>
          </tr></thead>
          <tbody className="divide-y divide-line">
            {followUps.map(item => <tr key={item.id}>
              <td className="px-4 py-3 text-ink">{kinds[item.kind]?.label ?? item.kind}</td>
              <td className="px-4 py-3 break-all text-ink">{item.email}</td>
              <td className="px-4 py-3"><Badge tone={tones[item.status] ?? "neutral"}>{item.status[0].toUpperCase() + item.status.slice(1)}</Badge>
                {item.detail && item.status !== "sent" && <span className="mt-1 block text-xs text-muted">{item.detail}</span>}</td>
              <td className="px-4 py-3 whitespace-nowrap text-ink">{when(item.sent_at ?? item.created_at)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </section>
  </section>;
}
