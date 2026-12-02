"use client";
import { useState } from "react";
import { storefront as c } from "@/content/copy";

// Before-and-after comparer: drag (or use the arrow keys on) the divider.
export function MapStudy() {
  const [split, setSplit] = useState(45);
  return <figure className="overflow-hidden rounded-xl bg-surface shadow-lg ring-1 ring-line">
    <div className="study">
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG studies */}
      <img src="/showcase/ink.svg" alt={c.example} className="block w-full" />
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG studies */}
      <img className="under block w-full" src="/showcase/sketch.svg" alt="" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
      <i aria-hidden style={{ left: split + "%" }} />
      <input aria-label={c.compare} type="range" min="0" max="100" value={split} onChange={e => setSplit(+e.target.value)} />
    </div>
    <figcaption className="border-t border-line px-4 py-3 text-sm text-muted">{c.caption}</figcaption>
  </figure>;
}
