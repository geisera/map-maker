"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Field, Input, Panel, Textarea } from "@/components/ui";
import { styleNames } from "@/config/styles";
import { when } from "./format";

// Prices (the markup on each print and the digital file's price) and the illustration prompt. Both pages
// load and save the same settings; each shows its own part.
type Settings = {
  unit_markup_cents: number; digital_price_cents: number;
  prompt_sketch: string | null; prompt_edit: string | null; style_treatments: Record<string, string>;
  updated_at?: string; updated_by?: string | null;
};
type Defaults = { sketch: string; edit: string; treatments: Record<string, string> };
type History = { id: number; changed_at: string; changed_by: string | null; previous: Settings };
type Form = { markup: string; digitalPrice: string; promptSketch: string; promptEdit: string; treatments: Record<string, string> };

const dollars = (cents: number) => (cents / 100).toFixed(2);
const money = (cents: number) => `$${dollars(cents)}`;

function toForm(settings: Settings, defaults: Defaults): Form {
  return {
    markup: dollars(settings.unit_markup_cents), digitalPrice: dollars(settings.digital_price_cents),
    promptSketch: settings.prompt_sketch ?? defaults.sketch, promptEdit: settings.prompt_edit ?? defaults.edit,
    treatments: Object.fromEntries(Object.keys(defaults.treatments).map(key => [key, settings.style_treatments?.[key] ?? defaults.treatments[key]])),
  };
}

function changes(entry: History, next: Settings | undefined) {
  if (!next) return "";
  const parts = [];
  if (entry.previous.unit_markup_cents !== next.unit_markup_cents) parts.push(`markup ${money(entry.previous.unit_markup_cents)} → ${money(next.unit_markup_cents)}`);
  if (entry.previous.digital_price_cents !== next.digital_price_cents) parts.push(`digital file ${money(entry.previous.digital_price_cents)} → ${money(next.digital_price_cents)}`);
  if (entry.previous.prompt_sketch !== next.prompt_sketch) parts.push("sketch prompt");
  if (entry.previous.prompt_edit !== next.prompt_edit) parts.push("edit prompt");
  if (JSON.stringify(entry.previous.style_treatments ?? {}) !== JSON.stringify(next.style_treatments ?? {})) parts.push("style descriptions");
  return parts.length ? parts.join(", ") : "No change";
}

export function AdminSettings({ section }: { section: "pricing" | "prompt" }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    fetch("/api/admin/settings", { cache: "no-store" })
      .then(async response => ({ ok: response.ok, body: await response.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!current) return;
        if (!ok) { setError(body.error ?? "Settings could not be loaded."); return; }
        setSettings(body.settings); setDefaults(body.defaults); setHistory(body.history); setForm(toForm(body.settings, body.defaults));
      })
      .catch(() => current && setError("Settings could not be loaded."));
    return () => { current = false; };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form || !defaults) return;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/admin/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "Settings were not saved."); return; }
    setSettings(body.settings); setHistory(body.history); setForm(toForm(body.settings, defaults));
    setNotice(section === "pricing" ? "Prices saved. New quotes and checkouts use them within a minute." : "Prompt saved. New illustrations use it within a minute.");
  }

  const title = section === "pricing" ? "Pricing" : "Illustration prompt";
  const custom = settings && (settings.prompt_sketch || settings.prompt_edit || Object.keys(settings.style_treatments ?? {}).length);
  return <section aria-labelledby="settings-title" className="space-y-8">
    <div>
      <h1 id="settings-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">{title}</h1>
      <p className="mt-1 text-sm text-muted">{section === "pricing"
        ? "What customers pay on top of Prodigi's price for each print, and the price of the digital file alone."
        : "The instructions sent to the image model with each sketch, and with each requested edit of a finished map."}</p>
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {notice && <Alert tone="success" role="status">{notice}</Alert>}

    {form && defaults && <form onSubmit={event => void save(event)} className="space-y-6">
      {section === "pricing" ? <Panel title="Prices" description="In US dollars. Orders already paid keep the price they were charged.">
        <div className="grid gap-6 sm:grid-cols-2">
          <Field id="markup" label="Markup per print" hint="Added to Prodigi's price of each copy, before shipping and tax.">
            <Input id="markup" type="number" inputMode="decimal" min={0} max={200} step={0.01} required value={form.markup}
              onChange={event => setForm({ ...form, markup: event.target.value })} />
          </Field>
          <Field id="digital-price" label="Digital file price" hint="The full-resolution JPEG and PNG, without the watermark.">
            <Input id="digital-price" type="number" inputMode="decimal" min={0.5} max={500} step={0.01} required value={form.digitalPrice}
              onChange={event => setForm({ ...form, digitalPrice: event.target.value })} />
          </Field>
        </div>
      </Panel> : <>
        {!custom && <Alert tone="info" role="status">The built-in prompt is in use.</Alert>}
        <Panel title="New map from a sketch" description="Placeholders: {style} is the chosen style's description below, {directions} is what the customer typed, and {lettering} is the title and subtitle instruction. All three are required."
          action={<Button size="sm" onClick={() => setForm({ ...form, promptSketch: defaults.sketch })} disabled={form.promptSketch === defaults.sketch}>Reset to default</Button>}>
          <Field id="prompt-sketch" label="Sketch prompt">
            <Textarea id="prompt-sketch" rows={12} maxLength={6000} required value={form.promptSketch} className="font-mono text-xs/5"
              onChange={event => setForm({ ...form, promptSketch: event.target.value })} />
          </Field>
        </Panel>
        <Panel title="Edit of a finished map" description="{directions} is the change the customer asked for, and is required."
          action={<Button size="sm" onClick={() => setForm({ ...form, promptEdit: defaults.edit })} disabled={form.promptEdit === defaults.edit}>Reset to default</Button>}>
          <Field id="prompt-edit" label="Edit prompt">
            <Textarea id="prompt-edit" rows={5} maxLength={6000} required value={form.promptEdit} className="font-mono text-xs/5"
              onChange={event => setForm({ ...form, promptEdit: event.target.value })} />
          </Field>
        </Panel>
        <Panel title="Styles" description="Each style's description fills {style} in the sketch prompt.">
          <div className="space-y-6">
            {Object.keys(defaults.treatments).map(key => <div key={key}>
              <Field id={`style-${key}`} label={styleNames[key] ?? key}>
                <Textarea id={`style-${key}`} rows={3} maxLength={2000} required value={form.treatments[key]} className="font-mono text-xs/5"
                  onChange={event => setForm({ ...form, treatments: { ...form.treatments, [key]: event.target.value } })} />
              </Field>
              {form.treatments[key] !== defaults.treatments[key] && <Button size="sm" className="mt-2"
                onClick={() => setForm({ ...form, treatments: { ...form.treatments, [key]: defaults.treatments[key] } })}>Reset to default</Button>}
            </div>)}
          </div>
        </Panel>
      </>}
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : section === "pricing" ? "Save prices" : "Save prompt"}</Button>
    </form>}

    {settings?.updated_by && <p className="text-sm text-muted">Last changed {when(settings.updated_at!)} by {settings.updated_by}.</p>}
    {history.length > 0 && <section aria-labelledby="history-title">
      <h2 id="history-title" className="text-lg font-semibold text-ink">Changes</h2>
      <ul className="mt-3 divide-y divide-line rounded-lg bg-surface text-sm shadow-xs ring-1 ring-line">
        {history.map((entry, index) => <li key={entry.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
          <span className="text-ink">{changes(entry, index === 0 ? settings ?? undefined : history[index - 1].previous)}</span>
          <span className="text-muted">{when(entry.changed_at)}{entry.changed_by ? ` · ${entry.changed_by}` : ""}</span>
        </li>)}
      </ul>
    </section>}
  </section>;
}
