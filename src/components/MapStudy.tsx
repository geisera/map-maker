"use client";
import { useState } from "react";
import { storefront as c } from "@/content/copy";

// Before-and-after comparer: drag (or use the arrow keys on) the divider.
export function MapStudy() {
  const [split, setSplit] = useState(45);
  return <figure className="overflow-hidden rounded-xl bg-surface shadow-lg ring-1 ring-line">
    <div className="study">
      {/* eslint-disable-next-line @next/next/no-img-element -- two exactly overlaid layers; the optimizer could size them differently */}
      <img src="/showcase/emberfall-illustration.webp" alt={c.study} width={1585} height={992} fetchPriority="high" className="block h-auto w-full" />
      {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
      <img className="under block h-auto w-full" src="/showcase/emberfall-sketch.webp" alt={c.studySketch} width={1585} height={992}
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
      <i aria-hidden style={{ left: split + "%" }} />
      <input aria-label={c.compare} type="range" min="0" max="100" value={split} onChange={e => setSplit(+e.target.value)} />
    </div>
    <figcaption className="border-t border-line px-4 py-3 text-sm text-muted">{c.caption}</figcaption>
  </figure>;
}
