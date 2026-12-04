"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";
import { ArrowLeftIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, OptionCards } from "@/components/ui";

// What an order's map looks like enlarged to a print: an overview of the printed area to pick a spot,
// then that spot at 300 dpi, shown at its printed size and pixel for pixel.

type Info = {
  reference: string; orderSize: string; size: string; sizes: { key: string; label: string }[];
  sourcePx: { width: number; height: number }; trimIn: { width: number; height: number };
  printPx: { width: number; height: number }; sourceDpi: number; factor: number;
};
const inchesOptions = ["2", "3", "4"] as const;
const cssPxPerInch = 96;

export function PrintPreview() {
  const { id } = useParams<{ id: string }>();
  const [size, setSize] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [point, setPoint] = useState({ x: 0.5, y: 0.5 });
  const [inches, setInches] = useState<(typeof inchesOptions)[number]>("3");
  // Read when the preview first draws, which is always in the browser (after the admin sign-in check).
  const [ratio] = useState(() => typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
  useEffect(() => {
    let live = true;
    fetch(`/api/admin/orders/${id}/print-preview?view=info${size ? `&size=${size}` : ""}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error ?? "The preview could not be made.");
        if (live) { setInfo(body); setError(""); }
      })
      .catch(err => live && setError(err instanceof Error ? err.message : "The preview could not be made."));
    return () => { live = false; };
  }, [id, size]);

  const shownSize = info?.size ?? size;
  const base = `/api/admin/orders/${id}/print-preview?size=${shownSize}`;
  const crop = `${base}&view=crop&x=${point.x.toFixed(3)}&y=${point.y.toFixed(3)}&inches=${inches}`;
  const cropPx = Number(inches) * 300;

  function pick(event: MouseEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    setPoint({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
  }

  // The chosen square, drawn on the overview.
  const marker = info && {
    width: Math.min(1, Number(inches) / info.trimIn.width) * 100,
    height: Math.min(1, Number(inches) / info.trimIn.height) * 100,
  };

  return <article aria-labelledby="print-title" className="space-y-8">
    <Link href={`/admin/orders/${id}`} className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeftIcon aria-hidden="true" className="size-4" /> Back to the order</Link>
    <div>
      <h1 id="print-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Print preview{info && ` · ${info.reference}`}</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted">How the approved map looks enlarged to a print at 300 dpi, made the same way as the print file sent to Prodigi. Click the map to look closely at any spot.</p>
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {info && <>
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <OptionCards name="preview-size" legend="Print size" value={size || info.size} onChange={value => setSize(value)}
          options={info.sizes.map(item => ({ value: item.key, title: item.label, label: item.label, detail: item.key === info.orderSize ? "Ordered" : undefined }))} />
        <OptionCards name="preview-inches" legend="Close-up area" value={inches} onChange={setInches}
          options={inchesOptions.map(value => ({ value, title: `${value} in`, label: `${value} by ${value} inches` }))} />
      </div>
      <dl className="grid gap-4 rounded-lg bg-surface p-5 text-sm shadow-xs ring-1 ring-line sm:grid-cols-4" data-testid="print-facts">
        <div><dt className="text-muted">Map</dt><dd className="mt-1 font-medium text-ink tabular-nums">{info.sourcePx.width} × {info.sourcePx.height} px</dd></div>
        <div><dt className="text-muted">Print file</dt><dd className="mt-1 font-medium text-ink tabular-nums">{info.printPx.width} × {info.printPx.height} px</dd></div>
        <div><dt className="text-muted">Enlarged</dt><dd className="mt-1 font-medium text-ink tabular-nums">{info.factor.toFixed(2)}×</dd></div>
        <div><dt className="text-muted">Map detail at this size</dt><dd className="mt-1 flex items-center gap-2 font-medium text-ink tabular-nums">{info.sourceDpi} dpi
          <Badge tone={info.sourceDpi >= 200 ? "success" : info.sourceDpi >= 120 ? "neutral" : "warn"}>{info.sourceDpi >= 200 ? "Sharp" : info.sourceDpi >= 120 ? "Good on a wall" : "Soft up close"}</Badge></dd></div>
      </dl>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="overview-title" className="space-y-2">
          <h2 id="overview-title" className="text-base font-semibold text-ink">Whole print · {info.trimIn.width} × {info.trimIn.height} in</h2>
          <button type="button" onClick={pick} aria-label="Choose the spot to look at closely" className="relative block w-full cursor-crosshair">
            {/* eslint-disable-next-line @next/next/no-img-element -- an authenticated admin image */}
            <img src={`${base}&view=overview`} alt={`The whole print at ${info.trimIn.width} by ${info.trimIn.height} inches`} className="block w-full rounded-sm ring-1 ring-line" />
            {marker && <span aria-hidden="true" className="pointer-events-none absolute border-2 border-accent bg-accent/10"
              style={{ width: `${marker.width}%`, height: `${marker.height}%`,
                left: `${Math.min(100 - marker.width, Math.max(0, point.x * 100 - marker.width / 2))}%`,
                top: `${Math.min(100 - marker.height, Math.max(0, point.y * 100 - marker.height / 2))}%` }} />}
          </button>
        </section>
        <section aria-labelledby="actual-title" className="space-y-2">
          <h2 id="actual-title" className="text-base font-semibold text-ink">At print size</h2>
          <p className="text-sm text-muted">{inches} × {inches} in of the print, drawn at about its real size on most screens. View it from the distance you’d stand from the print.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- an authenticated admin image */}
          <img src={crop} alt={`${inches} inch square of the print at print size`} width={Number(inches) * cssPxPerInch} height={Number(inches) * cssPxPerInch}
            className="rounded-sm ring-1 ring-line" style={{ width: Number(inches) * cssPxPerInch, height: Number(inches) * cssPxPerInch }} />
        </section>
      </div>
      <section aria-labelledby="pixels-title" className="space-y-2">
        <h2 id="pixels-title" className="text-base font-semibold text-ink">Every printed pixel</h2>
        <p className="text-sm text-muted">The same square at 300 dpi, one print pixel per screen pixel ({cropPx} × {cropPx}). This is far closer than anyone sees a print, and shows exactly what the enlargement did.</p>
        <div className="overflow-auto rounded-sm ring-1 ring-line">
          {/* eslint-disable-next-line @next/next/no-img-element -- an authenticated admin image */}
          <img src={crop} alt={`${inches} inch square of the print, one print pixel per screen pixel`} width={cropPx} height={cropPx}
            className="max-w-none" style={{ width: cropPx / ratio, height: cropPx / ratio, imageRendering: "pixelated" }} />
        </div>
      </section>
    </>}
  </article>;
}
