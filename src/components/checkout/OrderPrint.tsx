"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { LockClosedIcon, ShieldCheckIcon, ShoppingCartIcon, TruckIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, Checkbox, Field, Input, OptionCards, RadioCards, Select, Stepper, cx } from "@/components/ui";
import { checkoutCopy } from "@/content/copy";
import type { ProductKey, SizeKey } from "@/config/catalog";
import { formatCents } from "@/lib/pricing";
import { proofTransform, type ProofTransform } from "@/lib/proof";
import { stateForZip } from "@/lib/zip";

// The order panel. The customer chooses format, size, copies and speed with prices shown at every
// step, gives a ZIP code, sees the total, and approves the proof last. Checkout then records the
// approval, prices the approved proof (the only price charged) and opens Stripe Checkout.

type Catalog = {
  digital?: { priceCents: number; label: string };
  enabled: boolean; testMode: boolean; taxAtCheckout?: boolean; maxCopies: number; shippingMethods: string[];
  states: { code: string; name: string }[];
  sizes: { key: string; label: string }[];
  products: { key: string; label: string; plural: string; description: string; option: { label: string; values: { value: string; label: string }[] } | null }[];
};
type ListPrice = { product: string; size: string; unitPriceCents: number | null };
type Delivery = { method: string; unitPriceCents: number; shippingPriceCents: number; totalCents: number; transitDays: [number, number] | null };
type Preview = { key: string; delivery: Delivery[] };
type Quote = { id: string; totalCents: number; currency: string };

const zipPattern = /^\d{5}(-\d{4})?$/;
const zipKey = "wm:last-zip";
const money = (cents: number) => formatCents(cents, "USD");

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || "The request did not finish.");
  return json as T;
}

// Proof preview: the printed crop, the edge that may be trimmed (shaded) and the safe area (dashed).
function ProofPreview({ image, transform }: { image: HTMLImageElement; transform: ProofTransform }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const sheet = canvas.current;
    const context = sheet?.getContext("2d");
    if (!sheet || !context) return;
    const width = 600;
    const height = Math.round(width * transform.trimIn.height / transform.trimIn.width);
    sheet.width = width; sheet.height = height;
    const { crop } = transform;
    context.drawImage(image, crop.x * image.naturalWidth, crop.y * image.naturalHeight,
      crop.width * image.naturalWidth, crop.height * image.naturalHeight, 0, 0, width, height);
    const perInch = width / transform.trimIn.width;
    const bleed = transform.bleedIn * perInch;
    context.fillStyle = "rgba(152, 83, 35, 0.35)";
    context.fillRect(0, 0, width, bleed); context.fillRect(0, height - bleed, width, bleed);
    context.fillRect(0, bleed, bleed, height - 2 * bleed); context.fillRect(width - bleed, bleed, bleed, height - 2 * bleed);
    const safe = (transform.bleedIn + transform.safeIn) * perInch;
    context.setLineDash([8, 6]); context.lineWidth = 2; context.strokeStyle = "#985323";
    context.strokeRect(safe, safe, width - 2 * safe, height - 2 * safe);
  }, [image, transform]);
  return <canvas ref={canvas} className="h-auto w-full rounded-sm bg-white shadow-sm ring-1 ring-line" aria-label={`${checkoutCopy.proofTitle}: ${transform.trimIn.width} by ${transform.trimIn.height} inches`} />;
}

function readZip() {
  try { return window.localStorage.getItem(zipKey) ?? ""; } catch { return ""; }
}
function rememberZip(zip: string) {
  try { window.localStorage.setItem(zipKey, zip); } catch { /* storage unavailable */ }
}

// labelsReviewed: the customer has checked this version's place names against their sketch, which the
// "I checked the place names" box at the top of this section records (onLabelsReviewed). Ordering opens after it.
export function OrderPrint({ projectId, versionId, imageUrl, labelsReviewed, onLabelsReviewed }: {
  projectId: string; versionId: string; imageUrl: string; labelsReviewed: boolean; onLabelsReviewed: (value: boolean) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [list, setList] = useState<ListPrice[] | null>(null);
  // A print, or the full-resolution digital file alone.
  const [kind, setKind] = useState<"print" | "digital">("print");
  const [product, setProduct] = useState("");
  const [size, setSize] = useState("");
  const [option, setOption] = useState<string | null>(null);
  const [copies, setCopies] = useState(1);
  const [method, setMethod] = useState("Standard");
  const [postalCode, setPostalCode] = useState("");
  const [stateOverride, setStateOverride] = useState("");
  const [choosingState, setChoosingState] = useState(false);
  const [approved, setApproved] = useState(false);
  const [changeNote, setChangeNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  // The browser gets a screen-size copy; the proof and resolution note use the full map's size.
  const [fullSize, setFullSize] = useState<{ width: number; height: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showBar, setShowBar] = useState(false);
  // A discount code: checked when applied, shown as applied at checkout (Stripe takes it off the prints).
  const [codeInput, setCodeInput] = useState("");
  const [discount, setDiscount] = useState<{ code: string; description: string } | null>(null);
  const [codeError, setCodeError] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const checkoutButton = useRef<HTMLButtonElement>(null);
  const approval = useRef<HTMLDivElement>(null);
  const zipField = useRef<HTMLInputElement>(null);
  // Shown when Stripe sends the customer back with ?checkout=cancelled.
  const [notice] = useState(() => typeof window !== "undefined"
    && new URLSearchParams(window.location.search).get("checkout") === "cancelled" ? checkoutCopy.cancelled : "");

  useEffect(() => {
    fetch("/api/catalog", { cache: "no-store" }).then(response => response.json()).then((value: Catalog) => {
      setCatalog(value);
      const first = value.products[0];
      if (first) { setProduct(first.key); setOption(first.option?.values[0]?.value ?? null); }
      if (value.sizes[0]) setSize(value.sizes[1]?.key ?? value.sizes[0].key);
      if (value.shippingMethods.length && !value.shippingMethods.includes("Standard")) setMethod(value.shippingMethods[0]);
      setPostalCode(current => current || readZip());
    }).catch(() => setCatalog(null));
  }, []);

  useEffect(() => {
    if (!catalog?.enabled) return;
    fetch("/api/prices", { cache: "no-store" }).then(response => response.ok ? response.json() : null)
      .then(value => setList(value?.prices ?? null)).catch(() => setList(null));
  }, [catalog?.enabled]);

  useEffect(() => {
    const element = new Image();
    element.onload = () => setImage(element);
    // The proof is drawn from an unmarked preview-size copy, without the WorldbuilderMaps.com banner.
    element.src = `${imageUrl}?proof`;
    let live = true;
    fetch(`${imageUrl}?meta`).then(response => response.ok ? response.json() : null)
      .then(size => { if (live && size?.width && size?.height) setFullSize(size); }).catch(() => undefined);
    return () => { live = false; };
  }, [imageUrl]);

  // Live prices for the current choice, for every speed. Earlier answers are ignored once the choice moves on.
  const previewKey = product && size ? JSON.stringify([product, size, option, copies]) : "";
  useEffect(() => {
    if (!previewKey || !catalog?.enabled || !labelsReviewed) return;
    let current = true;
    const timer = window.setTimeout(() => {
      post<{ delivery: Delivery[] }>("/api/quotes/preview", { selection: { product, size, option }, copies })
        .then(value => { if (current) { setPreview({ key: previewKey, delivery: value.delivery }); setError(""); } })
        .catch(err => { if (current) { setPreview({ key: previewKey, delivery: [] }); setError(err instanceof Error ? err.message : ""); } });
    }, 250);
    return () => { current = false; window.clearTimeout(timer); };
  }, [previewKey, catalog?.enabled, labelsReviewed, product, size, option, copies]);

  // The mobile bar shows while the panel is on screen but its own checkout button is not.
  useEffect(() => {
    const section = panel.current, button = checkoutButton.current;
    if (!section || !button || typeof IntersectionObserver === "undefined") return;
    let panelVisible = false, buttonVisible = false;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target === section) panelVisible = entry.isIntersecting;
        if (entry.target === button) buttonVisible = entry.isIntersecting;
      }
      setShowBar(panelVisible && !buttonVisible);
    });
    observer.observe(section); observer.observe(button);
    return () => observer.disconnect();
  }, [catalog?.enabled, labelsReviewed]);

  const definition = catalog?.products.find(item => item.key === product);
  const sizeLabel = catalog?.sizes.find(item => item.key === size)?.label ?? "";
  const optionLabel = definition?.option?.values.find(item => item.value === option)?.label ?? null;
  const transform = useMemo(() => image && definition && size
    ? proofTransform(fullSize?.width ?? image.naturalWidth, fullSize?.height ?? image.naturalHeight, product as ProductKey, size as SizeKey, { width: 2, height: 3 })
    : null, [image, fullSize, definition, product, size]);

  if (!catalog?.enabled) return null;

  const fresh = preview?.key === previewKey ? preview : null;
  const chosen = fresh?.delivery.find(item => item.method === method) ?? null;
  const zip = postalCode.trim();
  const zipValid = zipPattern.test(zip);
  const zipState = zipValid ? stateForZip(zip) : null;
  const state = stateOverride || zipState || "";
  const stateName = catalog.states.find(item => item.code === state)?.name ?? "";
  const listPrice = (productKey: string, sizeKey: string) => list?.find(item => item.product === productKey && item.size === sizeKey)?.unitPriceCents ?? null;
  const fromPrice = (productKey: string) => {
    const prices = catalog.sizes.map(item => listPrice(productKey, item.key)).filter((cents): cents is number => cents !== null);
    return prices.length ? Math.min(...prices) : null;
  };
  const starting = catalog.products.map(item => ({ label: item.plural, cents: fromPrice(item.key) })).filter(item => item.cents !== null);
  const digital = kind === "digital" && !!catalog.digital;
  const missing = digital ? [] : [
    !zipValid && checkoutCopy.missing.zip,
    zipValid && !state && checkoutCopy.missing.state,
    !approved && checkoutCopy.missing.approve,
    !chosen && checkoutCopy.missing.price,
  ].filter((item): item is string => !!item);
  const ready = missing.length === 0;

  // Changing what is printed withdraws the approval, with a note saying why.
  function change(what: string, apply: () => void) {
    apply();
    if (approved) { setApproved(false); setChangeNote(checkoutCopy.reapprove(what)); }
    setError("");
  }

  function goToMissing() {
    if (!zipValid || (zipValid && !state)) { zipField.current?.focus(); zipField.current?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    if (!approved) { approval.current?.scrollIntoView({ block: "center", behavior: "smooth" }); approval.current?.querySelector("input")?.focus(); return; }
    checkoutButton.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  async function applyCode() {
    if (!codeInput.trim()) return;
    setCheckingCode(true); setCodeError(""); setDiscount(null);
    try {
      const result = await post<{ valid: boolean; code?: string; description?: string; message?: string }>("/api/discounts/check", { code: codeInput });
      if (result.valid && result.code && result.description) { setDiscount({ code: result.code, description: result.description }); setCodeInput(result.code); }
      else setCodeError(result.message ?? "That discount code isn't valid.");
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : "");
    }
    setCheckingCode(false);
  }

  // Opens Stripe Checkout, or says why the discount code stopped working.
  async function openCheckout(path: string, body: Record<string, unknown>) {
    const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ ...body, discountCode: discount?.code ?? null }) });
    const result = await response.json().catch(() => ({})) as { url?: string; error?: string; code?: string };
    if (response.ok && result.url) { window.location.assign(result.url); return; }
    // The code stopped working since it was checked (expired, or its one use was taken).
    if (result.code === "discount_invalid") { setDiscount(null); setCodeError(result.error ?? ""); }
    else setError(result.error || "The request did not finish.");
    setBusy(false);
  }

  async function checkout() {
    if (digital) {
      setBusy(true); setError("");
      try { await openCheckout("/api/checkout/digital", { projectId, versionId }); }
      catch (err) { setError(err instanceof Error ? err.message : ""); setBusy(false); }
      return;
    }
    if (!ready || !chosen) { goToMissing(); return; }
    setBusy(true); setError("");
    try {
      const { proof } = await post<{ proof: { id: string } }>("/api/proofs", {
        projectId, versionId, approved: true, selection: { product, size, option },
      });
      const { quote } = await post<{ quote: Quote }>("/api/quotes", {
        proofId: proof.id, copies, shippingMethod: method, postalCode: zip, state,
      });
      rememberZip(zip);
      if (quote.totalCents !== chosen.totalCents) {
        // Prodigi's price moved between the live price and checkout: show the new total and stop.
        setPreview(null);
        setError(checkoutCopy.priceChanged(formatCents(quote.totalCents, quote.currency)));
        setBusy(false);
        return;
      }
      await openCheckout("/api/checkout", { quoteId: quote.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : "");
      setBusy(false);
    }
  }

  const totalText = digital ? money(catalog.digital!.priceCents) : chosen ? money(chosen.totalCents) : null;

  return <section ref={panel} aria-labelledby="order-print-heading" className="@container rounded-lg bg-surface shadow-xs ring-1 ring-line">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
      <div>
        <h2 id="order-print-heading" className="flex items-center gap-2 text-base/7 font-semibold text-ink">
          <ShoppingCartIcon aria-hidden="true" className="size-5 text-primary" /> {checkoutCopy.heading}
        </h2>
        {starting.length > 0 && <p className="mt-0.5 text-sm text-muted tabular-nums" data-testid="starting-prices">
          {starting.map(item => `${item.label} from ${money(item.cents!)}`).join(" · ")}
        </p>}
      </div>
      {catalog.testMode && <Badge>{checkoutCopy.testMode}</Badge>}
    </div>
    <div className="px-4 py-5 sm:px-5">
      {notice && <Alert role="status" className="mb-5">{notice}</Alert>}
      <Checkbox id="labels-reviewed" checked={labelsReviewed} onChange={event => onLabelsReviewed(event.target.checked)} className="mb-5"
        label="I checked the place names against my sketch."
        description={labelsReviewed ? "Small or crowded lettering can change during illustration." : `Small or crowded lettering can change during illustration. ${checkoutCopy.reviewFirst}`} />
      {labelsReviewed && <div className="grid gap-8 @min-[48rem]:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] @min-[64rem]:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <fieldset disabled={busy} className="min-w-0 space-y-6">
          <legend className="sr-only">{checkoutCopy.heading}</legend>

          {catalog.digital && <RadioCards name="order-kind" legend={checkoutCopy.kind.legend} value={kind} columns="@min-[32rem]:grid-cols-2"
            onChange={value => { setKind(value as "print" | "digital"); setError(""); }}
            options={[
              { value: "print", title: checkoutCopy.kind.print, label: checkoutCopy.kind.print, description: checkoutCopy.kind.printDescription,
                detail: starting.length ? `From ${money(Math.min(...starting.map(item => item.cents!)))}` : undefined },
              { value: "digital", title: checkoutCopy.kind.digital, label: checkoutCopy.kind.digital,
                description: checkoutCopy.kind.digitalDescription(fullSize ? `${fullSize.width} × ${fullSize.height} px` : null),
                detail: money(catalog.digital.priceCents) },
            ]} />}

          {digital && <section aria-labelledby="digital-summary" className="rounded-lg bg-well p-4 sm:p-5">
            <h3 id="digital-summary" className="text-sm font-semibold text-ink">{checkoutCopy.summary}</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-ink">{checkoutCopy.kind.digitalLine}<span className="block text-muted">{checkoutCopy.kind.digitalNote}</span></dt>
                <dd className="text-ink tabular-nums">{money(catalog.digital!.priceCents)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink">{checkoutCopy.taxLine}</dt>
                <dd className="text-muted">{checkoutCopy.taxAtCheckout}</dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-line pt-3 text-base">
                <dt className="font-semibold text-ink">{checkoutCopy.totalLine}</dt>
                <dd className="font-semibold text-ink tabular-nums" data-testid="order-total">{money(catalog.digital!.priceCents)}</dd>
              </div>
            </dl>
          </section>}

          {!digital && <>
          <RadioCards name="print-product" legend={checkoutCopy.product} value={product} columns="@min-[32rem]:grid-cols-2"
            onChange={value => change("Format", () => {
              const next = catalog.products.find(item => item.key === value);
              setProduct(value); setOption(next?.option?.values[0]?.value ?? null);
            })}
            options={catalog.products.map(item => {
              const from = fromPrice(item.key);
              return { value: item.key, title: item.label, description: item.description, label: item.label,
                detail: from !== null ? `From ${money(from)}` : undefined };
            })} />

          <OptionCards name="print-size" legend={checkoutCopy.size} value={size}
            onChange={value => change("Size", () => setSize(value))}
            options={catalog.sizes.map(item => {
              const live = item.key === size ? fresh?.delivery[0]?.unitPriceCents : undefined;
              const cents = live ?? listPrice(product, item.key);
              return { value: item.key, title: item.label, label: item.label, disabled: list !== null && cents === null,
                detail: cents !== null && cents !== undefined ? money(cents) : undefined };
            })} />

          {definition?.option && <Field id="print-option" label={definition.option.label}>
            <Select id="print-option" value={option ?? ""} onChange={e => change(definition.option!.label, () => setOption(e.target.value))}>
              {definition.option.values.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </Field>}

          <Stepper id="print-copies" label={checkoutCopy.copies} value={copies} min={1} max={catalog.maxCopies}
            onChange={value => setCopies(value)} hint={chosen ? checkoutCopy.each(money(chosen.unitPriceCents)) : undefined} />

          <div>
          <RadioCards name="print-delivery" legend={checkoutCopy.delivery} value={method} onChange={setMethod}
            options={catalog.shippingMethods.map(name => {
              const item = fresh?.delivery.find(entry => entry.method === name);
              return { value: name, title: name, label: name, disabled: !!fresh && !item,
                description: item?.transitDays ? checkoutCopy.transit(item.transitDays[0], item.transitDays[1]) : undefined,
                detail: item ? money(item.shippingPriceCents) : fresh ? "Not available" : undefined };
            })} />
          <p className="mt-2 text-xs text-muted">{checkoutCopy.transitNote}</p>
          </div>

          <div className="grid gap-4 @min-[32rem]:grid-cols-2">
            <Field id="print-zip" label={checkoutCopy.postalCode}>
              <Input ref={zipField} id="print-zip" inputMode="numeric" autoComplete="shipping postal-code" maxLength={10} placeholder="12345"
                value={postalCode} onChange={e => { setPostalCode(e.target.value); setStateOverride(""); setChoosingState(false); }}
                aria-describedby="print-zip-state" />
            </Field>
            <div id="print-zip-state" className="self-end text-sm" aria-live="polite">
              {zipValid && zipState && !choosingState && <p className="flex flex-wrap items-center gap-x-2 py-1.5 text-ink">
                <span>{stateName} <span aria-hidden="true" className="text-success">✓</span></span>
                <button type="button" className="text-accent underline underline-offset-2" onClick={() => setChoosingState(true)}>{checkoutCopy.changeState}</button>
              </p>}
              {zipValid && (!zipState || choosingState) && <Field id="print-state" label={checkoutCopy.state} hint={!zipState ? checkoutCopy.zipUnknown : undefined}>
                <Select id="print-state" autoComplete="shipping address-level1" value={state} onChange={e => setStateOverride(e.target.value)}>
                  <option value="">Choose a state</option>
                  {catalog.states.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
                </Select>
              </Field>}
            </div>
          </div>

          <section aria-labelledby="order-summary" className="rounded-lg bg-well p-4 sm:p-5">
            <h3 id="order-summary" className="text-sm font-semibold text-ink">{checkoutCopy.summary}</h3>
            {!fresh && !error && <p role="status" className="mt-3 text-sm text-muted">{checkoutCopy.updating}</p>}
            {chosen && <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-ink">{sizeLabel} {definition?.label}{optionLabel && <span className="text-muted"> · {optionLabel}</span>}
                  <span className="block text-muted">{checkoutCopy.quantity(copies)} × {money(chosen.unitPriceCents)}</span></dt>
                <dd className="text-ink tabular-nums">{money(chosen.unitPriceCents * copies)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink">{checkoutCopy.shippingLine(method)}
                  {chosen.transitDays && <span className="block text-muted">{checkoutCopy.transit(chosen.transitDays[0], chosen.transitDays[1])} in transit after printing</span>}</dt>
                <dd className="text-ink tabular-nums">{money(chosen.shippingPriceCents)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink">{checkoutCopy.taxLine}{stateName && <span className="text-muted"> ({state})</span>}</dt>
                <dd className="text-muted">{checkoutCopy.taxAtCheckout}</dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-line pt-3 text-base">
                <dt className="font-semibold text-ink">{checkoutCopy.totalLine}</dt>
                <dd className="font-semibold text-ink tabular-nums" data-testid="order-total">{money(chosen.totalCents)}</dd>
              </div>
            </dl>}
          </section>

          {changeNote && !approved && <Alert role="status">{changeNote}</Alert>}
          <div ref={approval}>
            <Checkbox id="proof-approved" checked={approved} onChange={e => { setApproved(e.target.checked); setChangeNote(""); }}
              label={checkoutCopy.approve} description={checkoutCopy.proofHelp} />
          </div>
          </>}

          <div className="space-y-2">
            {discount
              ? <Alert tone="success" role="status">
                  {checkoutCopy.discount.applied(discount.code, discount.description)}{" "}
                  <button type="button" className="ml-1 font-medium underline underline-offset-2" onClick={() => { setDiscount(null); setCodeInput(""); }}>
                    {checkoutCopy.discount.remove}<span className="sr-only"> {discount.code}</span></button>
                </Alert>
              : <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); void applyCode(); }}>
                  <Field id="discount-code" label={checkoutCopy.discount.label} className="min-w-0 flex-1">
                    <Input id="discount-code" value={codeInput} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={32}
                      aria-invalid={codeError ? true : undefined} aria-describedby={codeError ? "discount-code-error" : undefined}
                      onChange={event => { setCodeInput(event.target.value); setCodeError(""); }} />
                  </Field>
                  <Button type="submit" disabled={checkingCode || !codeInput.trim()}>{checkingCode ? checkoutCopy.discount.checking : checkoutCopy.discount.apply}</Button>
                </form>}
            {codeError && <p id="discount-code-error" role="alert" className="text-sm text-danger">{codeError}</p>}
            {(discount || codeError) && <p className="text-xs text-muted">{checkoutCopy.discount.note}</p>}
          </div>

          <div>
            <Button ref={checkoutButton} variant="primary" size="lg" className="w-full" aria-describedby={ready ? undefined : "checkout-missing"}
              onClick={() => void checkout()}>
              {busy ? checkoutCopy.redirecting : totalText ? checkoutCopy.checkout(totalText) : checkoutCopy.checkoutPlain}
            </Button>
            {!ready && !busy && <ul id="checkout-missing" className="mt-2 space-y-0.5 text-sm text-muted">
              {missing.map(item => <li key={item}>{item}</li>)}
            </ul>}
            <ul className="mt-4 space-y-2 text-sm text-muted">
              {!digital && <li className="flex gap-2"><ShieldCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{checkoutCopy.trust.reprint} <Link href="/refunds" className="text-accent underline underline-offset-2">{checkoutCopy.trust.reprintLink}</Link></span></li>}
              <li className="flex gap-2"><LockClosedIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink" /><span>{checkoutCopy.trust.secure}</span></li>
              {!digital && <li className="flex gap-2"><TruckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink" /><span>{checkoutCopy.trust.made}</span></li>}
              {digital && <li className="flex gap-2"><ShieldCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" /><span>{checkoutCopy.kind.licence}</span></li>}
            </ul>
            <p className="mt-3 text-xs text-muted">{digital ? checkoutCopy.kind.finalSale : checkoutCopy.finalSale} By continuing you agree to the{" "}
              <Link href="/terms" className="underline underline-offset-2">terms</Link> and the{" "}
              <Link href="/refunds" className="underline underline-offset-2">refunds and reprints policy</Link>.</p>
          </div>
          {error && <Alert tone="error" role="alert">{error}</Alert>}
        </fieldset>

        {!digital && image && transform && <figure className="order-first space-y-2 @min-[48rem]:order-none @min-[48rem]:sticky @min-[48rem]:top-4 @min-[48rem]:self-start">
          <figcaption className="text-sm font-medium text-ink">{checkoutCopy.proofTitle} · {transform.trimIn.width} × {transform.trimIn.height} in</figcaption>
          <ProofPreview image={image} transform={transform} />
          <p className="text-xs/5 text-muted">{checkoutCopy.proofHelp}</p>
          {transform.effectiveDpi < 150 && <p className="text-xs/5 text-muted">{checkoutCopy.lowResolution}</p>}
        </figure>}
      </div>}
    </div>

    {labelsReviewed && <div aria-hidden={!showBar} className={cx("fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 shadow-lg backdrop-blur transition-transform md:hidden",
      showBar ? "translate-y-0" : "pointer-events-none translate-y-full")}>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-ink">{checkoutCopy.stickyTotal} <span className="font-semibold tabular-nums">{totalText ?? "—"}</span></p>
        <Button variant="primary" tabIndex={showBar ? 0 : -1} disabled={busy} onClick={() => ready ? void checkout() : goToMissing()}>{checkoutCopy.stickyCheckout}</Button>
      </div>
    </div>}
  </section>;
}
