import { useEffect, useRef, type PointerEvent } from "react";
import type { DraftCrop } from "@/lib/draft";

const controls = ["Move", "Top left", "Top right", "Bottom left", "Bottom right"] as const;
type Control = typeof controls[number];
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export function PortraitCropper({ ratio, photo, turns, width, height, crop, disabled, onChange }: {
  ratio: number; photo: ImageBitmap; turns: number; width: number; height: number; crop: DraftCrop;
  disabled: boolean; onChange: (crop: DraftCrop) => void;
}) {
  const slope = 1 / ratio;
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; initial: DraftCrop } | null>(null);
  useEffect(() => {
    const sheet = canvas.current!;
    const scale = Math.min(1, 1600 / Math.max(width, height));
    sheet.width = Math.max(1, Math.round(width * scale));
    sheet.height = Math.max(1, Math.round(height * scale));
    const ctx = sheet.getContext("2d");
    if (!ctx) return;
    ctx.translate(sheet.width / 2, sheet.height / 2);
    ctx.scale(sheet.width / width, sheet.height / height);
    ctx.rotate(turns * Math.PI / 2);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
  }, [photo, turns, width, height]);

  function adjust(control: Control, initial: DraftCrop, dx: number, dy: number) {
    const x = width * initial.left / 100, y = height * initial.top / 100;
    const w = width * (100 - initial.left - initial.right) / 100, h = w * slope;
    let left = x, top = y, nextWidth = w;
    if (control === "Move") {
      left = clamp(x + dx, 0, width - w);
      top = clamp(y + dy, 0, height - h);
    } else {
      const sx = control.endsWith("left") ? -1 : 1;
      const sy = control.startsWith("Top") ? -1 : 1;
      const anchorX = sx < 0 ? x + w : x, anchorY = sy < 0 ? y + h : y;
      const max = Math.min(sx < 0 ? anchorX : width - anchorX, (sy < 0 ? anchorY : height - anchorY) / slope);
      nextWidth = clamp(w + (sx * dx + slope * sy * dy) / (1 + slope * slope), Math.min(max, Math.min(width, height / slope) / 10), max);
      left = sx < 0 ? anchorX - nextWidth : anchorX;
      top = sy < 0 ? anchorY - nextWidth * slope : anchorY;
    }
    onChange({ left: Math.max(0, left / width * 100), right: Math.max(0, (width - left - nextWidth) / width * 100),
      top: Math.max(0, top / height * 100), bottom: Math.max(0, (height - top - nextWidth * slope) / height * 100) });
  }
  function move(event: PointerEvent, control: Control) {
    const active = drag.current;
    if (disabled || !active || event.pointerId !== active.id) return;
    const rect = canvas.current!.getBoundingClientRect();
    adjust(control, active.initial, (event.clientX - active.x) * width / rect.width, (event.clientY - active.y) * height / rect.height);
  }
  return <>
    <p className="text-center text-sm text-muted">Drag a corner to resize or drag inside to move. Use arrow keys for fine adjustments.</p>
    <div className="crop-stage rounded-md shadow-sm" style={{ width: `min(100%, ${70 * width / height}vh)`, aspectRatio: width / height }}>
      <canvas ref={canvas} aria-label="Sketch to crop"/>
      <div className="crop-frame" style={{ left: crop.left + "%", top: crop.top + "%", right: crop.right + "%", bottom: crop.bottom + "%" }}>
        {controls.map(control => <button key={control} type="button" disabled={disabled} aria-label={control === "Move" ? "Move crop" : control + " crop handle"}
          data-control={control}
          onPointerDown={e => {
            if (drag.current || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, initial: crop };
          }}
          onPointerMove={e => move(e, control)}
          onLostPointerCapture={e => { if (drag.current?.id === e.pointerId) drag.current = null; }}
          onKeyDown={e => {
            const step = Math.max(1, Math.min(width, height) / 150);
            const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
            const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
            if (dx || dy) { e.preventDefault(); adjust(control, crop, dx, dy); }
          }}/>)}
      </div>
    </div>
  </>;
}
