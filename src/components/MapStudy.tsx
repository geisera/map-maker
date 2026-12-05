"use client";
import { useEffect, useRef, useState } from "react";
import { storefront as c } from "@/content/copy";

// One sweep of the divider, there and back, in milliseconds, between these two positions (percent).
const sweepMs = 7000;
const [low, high] = [22, 78];

// Before-and-after comparer: drag (or use the arrow keys on) the divider. Until someone touches it, the
// divider sweeps slowly back and forth to show that it moves; it stays still for visitors who ask for
// reduced motion, and pauses while the picture is off screen.
export function MapStudy() {
  const [split, setSplit] = useState(45);
  const [moving, setMoving] = useState(true);
  const frame = useRef<HTMLDivElement>(null);
  const sketch = useRef<HTMLImageElement>(null);
  const divider = useRef<HTMLElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const position = useRef(45);

  useEffect(() => {
    if (!moving || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let request = 0, visible = true, last = 0, phase = Math.asin((45 - (low + high) / 2) / ((high - low) / 2));
    // The animation moves the layers directly, so the page doesn't re-render on every frame.
    const draw = (value: number) => {
      position.current = value;
      if (sketch.current) sketch.current.style.clipPath = `inset(0 ${100 - value}% 0 0)`;
      if (divider.current) divider.current.style.left = `${value}%`;
      if (slider.current) slider.current.value = String(Math.round(value));
    };
    const tick = (time: number) => {
      if (last) phase += ((time - last) / sweepMs) * 2 * Math.PI;
      last = time;
      draw((low + high) / 2 + ((high - low) / 2) * Math.sin(phase));
      request = visible ? requestAnimationFrame(tick) : 0;
    };
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !request) { last = 0; request = requestAnimationFrame(tick); }
    });
    if (frame.current) watcher.observe(frame.current);
    request = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(request); watcher.disconnect(); };
  }, [moving]);

  // The first touch, click, key or focus on the comparer stops the sweep where it is.
  const takeOver = () => {
    if (!moving) return;
    setMoving(false);
    setSplit(Math.round(position.current));
  };

  return <figure className="overflow-hidden rounded-xl bg-surface shadow-lg ring-1 ring-line">
    <div className="study" ref={frame} onPointerDown={takeOver}>
      {/* eslint-disable-next-line @next/next/no-img-element -- two exactly overlaid layers; the optimizer could size them differently */}
      <img src="/showcase/emberfall-illustration.webp" alt={c.study} width={1585} height={992} fetchPriority="high" className="block h-auto w-full" />
      {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
      <img ref={sketch} className="under block h-auto w-full" src="/showcase/emberfall-sketch.webp" alt={c.studySketch} width={1585} height={992}
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
      <i ref={divider} aria-hidden style={{ left: split + "%" }} />
      <input ref={slider} aria-label={c.compare} type="range" min="0" max="100" value={split}
        onFocus={takeOver} onKeyDown={takeOver} onChange={e => { setMoving(false); setSplit(+e.target.value); }} />
    </div>
    <figcaption className="border-t border-line px-4 py-3 text-sm text-muted">{c.caption}</figcaption>
  </figure>;
}
