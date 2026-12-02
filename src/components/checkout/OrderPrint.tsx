"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ShoppingCartIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, Checkbox, Field, Input, Select } from "@/components/ui";
import { checkoutCopy } from "@/content/copy";
import type { ProductKey, SizeKey } from "@/config/catalog";
import { formatCents } from "@/lib/pricing";
import { proofTransform, type ProofTransform } from "@/lib/proof";

type Catalog = {
  enabled: boolean; testMode: boolean; taxAtCheckout?: boolean; maxCopies: number; shippingMethods: string[];
  states: { code: string; name: string }[];
  sizes: { key: string; label: string }[];
  products: { key: string; label: string; description: string; option: { label: string; values: { value: string; label: string }[] } | null }[];
};
type Quote = { id: string; copies: number; currency: string; unitPriceCents: number; shippingPriceCents: number; totalCents: number;
  postalCode: string; state: string };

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

export function OrderPrint({ projectId, versionId, imageUrl, labelsReviewed }: {
  projectId: string; versionId: string; imageUrl: string; labelsReviewed: boolean;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [product, setProduct] = useState("");
  const [size, setSize] = useState("");
  const [option, setOption] = useState<string | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [proofId, setProofId] = useState("");
  const [copies, setCopies] = useState(1);
  const [delivery, setDelivery] = useState("Standard");
  const [postalCode, setPostalCode] = useState("");
  const [state, setState] = useState("");
  const areaReady = /^\d{5}(-\d{4})?$/.test(postalCode.trim()) && state !== "";
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // Shown when Stripe sends the customer back with ?checkout=cancelled.
  const [notice] = useState(() => typeof window !== "undefined"
    && new URLSearchParams(window.location.search).get("checkout") === "cancelled" ? checkoutCopy.cancelled : "");

  useEffect(() => {
    fetch("/api/catalog", { cache: "no-store" }).then(response => response.json()).then((value: Catalog) => {
      setCatalog(value);
      const first = value.products[0];
      if (first) { setProduct(first.key); setOption(first.option?.values[0]?.value ?? null); }
      if (value.sizes[0]) setSize(value.sizes[1]?.key ?? value.sizes[0].key);
    }).catch(() => setCatalog(null));
  }, []);

  useEffect(() => {
    const element = new Image();
    element.onload = () => setImage(element);
    element.src = imageUrl;
  }, [imageUrl]);

  // Any change to what is printed withdraws the approval and the price. The parent remounts this
  // component when the selected version changes.
  function choose(change: () => void) { change(); setProofId(""); setQuote(null); setError(""); }
  function adjust(change: () => void) { change(); setQuote(null); }

  const definition = catalog?.products.find(item => item.key === product);
  const transform = useMemo(() => image && definition && size
    ? proofTransform(image.naturalWidth, image.naturalHeight, product as ProductKey, size as SizeKey, { width: 2, height: 3 })
    : null, [image, definition, product, size]);

  if (!catalog?.enabled) return null;

  async function approve(checked: boolean) {
    if (!checked) { setProofId(""); setQuote(null); return; }
    setBusy("approve"); setError("");
    try {
      const { proof } = await post<{ proof: { id: string } }>("/api/proofs", {
        projectId, versionId, approved: true, selection: { product, size, option },
      });
      setProofId(proof.id);
    } catch (err) { setError(err instanceof Error ? err.message : ""); }
    finally { setBusy(""); }
  }

  async function price() {
    setBusy("quote"); setError("");
    try { setQuote((await post<{ quote: Quote }>("/api/quotes", { proofId, copies, shippingMethod: delivery, postalCode: postalCode.trim(), state })).quote); }
    catch (err) { setError(err instanceof Error ? err.message : ""); }
    finally { setBusy(""); }
  }

  async function checkout() {
    if (!quote) return;
    setBusy("checkout"); setError("");
    try { window.location.assign((await post<{ url: string }>("/api/checkout", { quoteId: quote.id })).url); }
    catch (err) { setError(err instanceof Error ? err.message : ""); setBusy(""); }
  }

  return <section aria-labelledby="order-print-heading" className="overflow-hidden rounded-lg bg-surface shadow-xs ring-1 ring-line">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
      <h2 id="order-print-heading" className="flex items-center gap-2 text-base/7 font-semibold text-ink">
        <ShoppingCartIcon aria-hidden="true" className="size-5 text-primary" /> {checkoutCopy.heading}
      </h2>
      {catalog.testMode && <Badge>{checkoutCopy.testMode}</Badge>}
    </div>
    <div className="space-y-6 px-4 py-5 sm:px-5">
      {notice && <Alert role="status">{notice}</Alert>}
      {!labelsReviewed ? <p className="text-sm text-muted">{checkoutCopy.reviewFirst}</p> : <fieldset disabled={busy !== ""}>
        <legend className="sr-only">{checkoutCopy.heading}</legend>
        <div className="grid gap-8 md:grid-cols-2">
          <div className="space-y-5">
            <Field id="print-product" label={checkoutCopy.product} hint={definition?.description}>
              <Select id="print-product" value={product} onChange={e => {
                const next = catalog.products.find(item => item.key === e.target.value);
                choose(() => { setProduct(e.target.value); setOption(next?.option?.values[0]?.value ?? null); });
              }}>
                {catalog.products.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
              </Select>
            </Field>
            <Field id="print-size" label={checkoutCopy.size}>
              <Select id="print-size" value={size} onChange={e => choose(() => setSize(e.target.value))}>
                {catalog.sizes.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
              </Select>
            </Field>
            {definition?.option && <Field id="print-option" label={definition.option.label}>
              <Select id="print-option" value={option ?? ""} onChange={e => choose(() => setOption(e.target.value))}>
                {definition.option.values.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </Select>
            </Field>}
            <Checkbox id="proof-approved" checked={proofId !== "" || busy === "approve"} onChange={e => void approve(e.target.checked)}
              label={checkoutCopy.approve} description={checkoutCopy.proofHelp} />
          </div>
          {image && transform && <figure className="space-y-2">
            <figcaption className="text-sm font-medium text-ink">{checkoutCopy.proofTitle} · {transform.trimIn.width} × {transform.trimIn.height} in</figcaption>
            <ProofPreview image={image} transform={transform} />
            {transform.effectiveDpi < 150 && <p className="text-xs/5 text-muted">{checkoutCopy.lowResolution}</p>}
          </figure>}
        </div>

        {proofId && <div className="mt-8 grid gap-5 border-t border-line pt-6 sm:grid-cols-2">
          <Field id="print-zip" label={checkoutCopy.postalCode}>
            <Input id="print-zip" inputMode="numeric" autoComplete="shipping postal-code" maxLength={10} placeholder="12345"
              value={postalCode} onChange={e => adjust(() => setPostalCode(e.target.value))} />
          </Field>
          <Field id="print-state" label={checkoutCopy.state}>
            <Select id="print-state" autoComplete="shipping address-level1" value={state} onChange={e => adjust(() => setState(e.target.value))}>
              <option value="">Choose a state</option>
              {catalog.states.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
            </Select>
          </Field>
          <Field id="print-copies" label={checkoutCopy.copies}>
            <Input id="print-copies" type="number" min={1} max={catalog.maxCopies} value={copies}
              onChange={e => adjust(() => setCopies(Math.min(catalog.maxCopies, Math.max(1, Number(e.target.value) || 1))))} />
          </Field>
          <Field id="print-delivery" label={checkoutCopy.delivery}>
            <Select id="print-delivery" value={delivery} onChange={e => adjust(() => setDelivery(e.target.value))}>
              {catalog.shippingMethods.map(method => <option key={method} value={method}>{method}</option>)}
            </Select>
          </Field>
          {!quote && <Button className="sm:col-span-2 sm:justify-self-start" disabled={!areaReady} onClick={() => void price()}>
            {busy === "quote" ? checkoutCopy.pricing : checkoutCopy.getPrice}</Button>}
        </div>}

        {quote && <div className="mt-6 rounded-lg bg-well p-4 sm:p-5">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-muted">{checkoutCopy.priceLine} ({quote.copies} × {formatCents(quote.unitPriceCents, quote.currency)})</dt>
              <dd className="font-medium text-ink tabular-nums">{formatCents(quote.unitPriceCents * quote.copies, quote.currency)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">{checkoutCopy.shippingLine}</dt>
              <dd className="font-medium text-ink tabular-nums">{formatCents(quote.shippingPriceCents, quote.currency)}</dd></div>
            <div className="flex justify-between gap-4 border-t border-line pt-3 text-base"><dt className="font-semibold text-ink">{checkoutCopy.totalLine}</dt>
              <dd className="font-semibold text-ink tabular-nums">{formatCents(quote.totalCents, quote.currency)}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-muted">{checkoutCopy.pricedFor(quote.postalCode, quote.state)} {checkoutCopy.priceExpires}
            {catalog.taxAtCheckout && <> {checkoutCopy.taxAtCheckout}</>}</p>
          <Button variant="primary" size="lg" className="mt-4 w-full" onClick={() => void checkout()}>
            {busy === "checkout" ? checkoutCopy.redirecting : checkoutCopy.checkout}
          </Button>
          <p className="mt-3 text-xs text-muted">{checkoutCopy.finalSale} By continuing you agree to the{" "}
            <Link href="/terms" className="underline underline-offset-2">terms</Link> and the{" "}
            <Link href="/refunds" className="underline underline-offset-2">refunds and reprints policy</Link>.</p>
        </div>}
      </fieldset>}
      {error && <Alert tone="error" role="alert">{error}</Alert>}
    </div>
  </section>;
}
