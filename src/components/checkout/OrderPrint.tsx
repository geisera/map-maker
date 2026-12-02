"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ShoppingCart } from "lucide-react";
import { checkoutCopy } from "@/content/copy";
import type { ProductKey, SizeKey } from "@/config/catalog";
import { formatCents } from "@/lib/pricing";
import { proofTransform, type ProofTransform } from "@/lib/proof";

type Catalog = {
  enabled: boolean; testMode: boolean; maxCopies: number; shippingMethods: string[];
  sizes: { key: string; label: string }[];
  products: { key: string; label: string; description: string; option: { label: string; values: { value: string; label: string }[] } | null }[];
};
type Quote = { id: string; copies: number; currency: string; unitPriceCents: number; shippingPriceCents: number; totalCents: number };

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
  return <canvas ref={canvas} className="proof" aria-label={`${checkoutCopy.proofTitle}: ${transform.trimIn.width} by ${transform.trimIn.height} inches`} />;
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
    try { setQuote((await post<{ quote: Quote }>("/api/quotes", { proofId, copies, shippingMethod: delivery })).quote); }
    catch (err) { setError(err instanceof Error ? err.message : ""); }
    finally { setBusy(""); }
  }

  async function checkout() {
    if (!quote) return;
    setBusy("checkout"); setError("");
    try { window.location.assign((await post<{ url: string }>("/api/checkout", { quoteId: quote.id })).url); }
    catch (err) { setError(err instanceof Error ? err.message : ""); setBusy(""); }
  }

  return <section className="order-print" aria-labelledby="order-print-heading">
    <h2 id="order-print-heading"><ShoppingCart size={18} aria-hidden="true" /> {checkoutCopy.heading}</h2>
    {catalog.testMode && <p className="test-mode">{checkoutCopy.testMode}</p>}
    {notice && <p role="status">{notice}</p>}
    {!labelsReviewed ? <p>{checkoutCopy.reviewFirst}</p> : <fieldset disabled={busy !== ""}>
      <legend className="sr-only">{checkoutCopy.heading}</legend>
      <label>{checkoutCopy.product}<select value={product} onChange={e => {
        const next = catalog.products.find(item => item.key === e.target.value);
        choose(() => { setProduct(e.target.value); setOption(next?.option?.values[0]?.value ?? null); });
      }}>
        {catalog.products.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></label>
      {definition && <small>{definition.description}</small>}
      <label>{checkoutCopy.size}<select value={size} onChange={e => choose(() => setSize(e.target.value))}>
        {catalog.sizes.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></label>
      {definition?.option && <label>{definition.option.label}<select value={option ?? ""} onChange={e => choose(() => setOption(e.target.value))}>
        {definition.option.values.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select></label>}

      {image && transform && <figure>
        <figcaption>{checkoutCopy.proofTitle} · {transform.trimIn.width} × {transform.trimIn.height} in</figcaption>
        <ProofPreview image={image} transform={transform} />
        <small>{checkoutCopy.proofHelp}</small>
        {transform.effectiveDpi < 150 && <small>{checkoutCopy.lowResolution}</small>}
      </figure>}
      <label><span><input type="checkbox" checked={proofId !== "" || busy === "approve"} onChange={e => void approve(e.target.checked)} /> {checkoutCopy.approve}</span></label>

      {proofId && <>
        <label>{checkoutCopy.copies}<input type="number" min={1} max={catalog.maxCopies} value={copies}
          onChange={e => adjust(() => setCopies(Math.min(catalog.maxCopies, Math.max(1, Number(e.target.value) || 1))))} /></label>
        <label>{checkoutCopy.delivery}<select value={delivery} onChange={e => adjust(() => setDelivery(e.target.value))}>
          {catalog.shippingMethods.map(method => <option key={method} value={method}>{method}</option>)}
        </select></label>
        {!quote && <button type="button" onClick={() => void price()}>{busy === "quote" ? checkoutCopy.pricing : checkoutCopy.getPrice}</button>}
      </>}
      {quote && <div className="quote">
        <dl>
          <dt>{checkoutCopy.priceLine} ({quote.copies} × {formatCents(quote.unitPriceCents, quote.currency)})</dt>
          <dd>{formatCents(quote.unitPriceCents * quote.copies, quote.currency)}</dd>
          <dt>{checkoutCopy.shippingLine}</dt><dd>{formatCents(quote.shippingPriceCents, quote.currency)}</dd>
          <dt>{checkoutCopy.totalLine}</dt><dd>{formatCents(quote.totalCents, quote.currency)}</dd>
        </dl>
        <small>{checkoutCopy.priceExpires}</small>
        <button type="button" className="primary" onClick={() => void checkout()}>
          {busy === "checkout" ? checkoutCopy.redirecting : checkoutCopy.checkout}
        </button>
      </div>}
    </fieldset>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
