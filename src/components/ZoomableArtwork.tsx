"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { cx } from "@/components/ui";

// The finished map in the studio. Zoom enlarges the picture inside a frame that keeps the size of the
// unzoomed map (the width available, at most 75% of the window's height), so nothing around it moves.
// The frame scrolls (wheel, touch, keyboard, or dragging with the mouse), and zooming keeps the point
// at its centre in place.
export function ZoomableArtwork({ src, alt, zoom, onRatio }: { src: string; alt: string; zoom: number; onRatio?: (ratio: number) => void }) {
  const outer = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const centre = useRef({ x: 0.5, y: 0.5 });
  const shownZoom = useRef(zoom);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  // The unzoomed size, refitted when the column or the window changes size.
  useEffect(() => {
    const element = outer.current;
    if (!ratio || !element) return;
    const fit = () => {
      const width = Math.max(1, Math.min(element.clientWidth, window.innerHeight * 0.75 * ratio));
      setBox(current => current && Math.abs(current.width - width) < 0.5 ? current : { width, height: width / ratio });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    window.addEventListener("resize", fit);
    return () => { observer.disconnect(); window.removeEventListener("resize", fit); };
  }, [ratio]);

  // After a zoom change, scroll so the same point of the map stays in the middle of the frame.
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || !box || shownZoom.current === zoom) return;
    shownZoom.current = zoom;
    element.scrollLeft = centre.current.x * element.scrollWidth - element.clientWidth / 2;
    element.scrollTop = centre.current.y * element.scrollHeight - element.clientHeight / 2;
  }, [zoom, box]);

  function remember() {
    const element = frame.current;
    if (!element || !element.scrollWidth) return;
    centre.current = {
      x: (element.scrollLeft + element.clientWidth / 2) / element.scrollWidth,
      y: (element.scrollTop + element.clientHeight / 2) / element.scrollHeight,
    };
  }

  const zoomed = zoom > 100 && !!box;
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (!zoomed || event.pointerType !== "mouse" || event.button !== 0 || !frame.current) return;
    drag.current = { x: event.clientX, y: event.clientY, left: frame.current.scrollLeft, top: frame.current.scrollTop };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !frame.current) return;
    frame.current.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
    frame.current.scrollTop = drag.current.top - (event.clientY - drag.current.y);
  };
  const end = () => { drag.current = null; };

  return <div ref={outer} className="w-full">
    <div ref={frame} data-testid="artwork-frame" onScroll={remember} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      tabIndex={zoomed ? 0 : undefined} role={zoomed ? "region" : undefined} aria-label={zoomed ? `${alt}, zoomed to ${zoom}%: scroll or drag to move around` : undefined}
      className={cx("mx-auto overflow-auto overscroll-contain rounded-md shadow-lg ring-1 ring-line focus-visible:outline-2 focus-visible:outline-accent",
        box ? "" : "w-fit max-w-full", zoomed && "cursor-grab active:cursor-grabbing")}
      style={box ? { width: box.width, height: box.height } : undefined}>
      <Image src={src} alt={alt} unoptimized width={1024} height={1536} draggable={false}
        onLoad={event => { const next = event.currentTarget.naturalWidth / event.currentTarget.naturalHeight; setRatio(next); onRatio?.(next); }}
        className={box ? "block max-w-none select-none" : "block h-auto max-h-[75vh] w-auto max-w-full"}
        style={box ? { width: box.width * zoom / 100, height: box.height * zoom / 100 } : undefined} />
    </div>
  </div>;
}
