"use client";

import { useEffect, useState } from "react";
import NextImage from "next/image";
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Download,
  LockKeyhole,
  Printer,
  X,
} from "lucide-react";
import type { Landmark, MapScene, PlaceLabel } from "@/types/map";

export const printFormats = [
  { id: "rag", name: "Archival Cotton Rag Print", dimensions: "18 × 24 in", price: 68, note: "Museum-grade, matte finish" },
  { id: "scroll", name: "Oak-Hanger Canvas Scroll", dimensions: "24 × 36 in", price: 124, note: "Hand-stained solid oak rails" },
  { id: "mat", name: "34″ × 34″ Neoprene RPG Mat", dimensions: "34 × 34 in", price: 89, note: "Stitched edge, non-slip backing" },
] as const;

export type PrintFormatId = (typeof printFormats)[number]["id"];

interface ProofModalProps {
  open: boolean;
  sceneVersion: string;
  scene: MapScene;
  terrainUrl: string | null;
  existingProof: string | null;
  locked: boolean;
  selectedFormat: PrintFormatId;
  onSelectFormat: (format: PrintFormatId) => void;
  onApprove: (proof: string) => void;
  onClose: () => void;
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load a map layer for the proof."));
    image.src = source;
  });
}

async function flattenProof(scene: MapScene, terrainUrl: string | null): Promise<string> {
  const canvas = document.createElement("canvas");
  const terrain = terrainUrl ? await loadImage(terrainUrl) : null;
  canvas.width = terrain?.naturalWidth || 1200;
  canvas.height = terrain?.naturalHeight || 800;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not create the proof canvas.");
  context.fillStyle = "#e9dfc5";
  context.fillRect(0, 0, canvas.width, canvas.height);

  if (terrain) {
    context.drawImage(terrain, 0, 0, canvas.width, canvas.height);
  }
  if (scene.sourceImage && scene.sketchOpacity > 0) {
    const sketch = await loadImage(scene.sourceImage);
    context.globalAlpha = scene.sketchOpacity / 100;
    context.drawImage(sketch, 0, 0, canvas.width, canvas.height);
    context.globalAlpha = 1;
  }

  for (const item of scene.items) {
    const x = (item.x / 100) * canvas.width;
    const y = (item.y / 100) * canvas.height;
    if (item.type === "label") {
      drawLabel(context, item, x, y);
    } else {
      drawLandmark(context, item, x, y);
    }
  }
  return canvas.toDataURL("image/png");
}

function drawLabel(context: CanvasRenderingContext2D, item: PlaceLabel, x: number, y: number) {
  context.save();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = item.kind === "water" ? "#536e72" : "#413b2b";
  const fontSize = Math.max(12, item.size * (1200 / 900));
  const style = item.kind === "region" || item.kind === "water" ? "italic " : "";
  const weight = item.kind === "capital" ? "bold " : "";
  context.font = `${style}${weight}${fontSize}px Georgia, serif`;
  if (item.kind === "capital") {
    context.fillText("♛", x, y - fontSize * 0.85);
  }
  context.fillText(item.text, x, y);
  context.restore();
}

function drawLandmark(context: CanvasRenderingContext2D, item: Landmark, x: number, y: number) {
  context.save();
  context.translate(x, y);
  context.fillStyle = "#564b35";
  context.strokeStyle = "#564b35";
  context.lineWidth = 3;
  if (item.kind === "mountain") {
    context.beginPath();
    context.moveTo(-14, 11);
    context.lineTo(0, -13);
    context.lineTo(15, 11);
    context.closePath();
    context.fill();
    context.fillStyle = "#eee5cf";
    context.fillRect(-2, -10, 5, 8);
  } else if (item.kind === "castle") {
    context.fillRect(-11, -9, 22, 21);
    context.fillRect(-15, -15, 8, 11);
    context.fillRect(7, -15, 8, 11);
    context.fillStyle = "#e9dfc5";
    context.fillRect(-2, 2, 5, 10);
  } else if (item.kind === "port") {
    context.beginPath();
    context.arc(0, -2, 9, Math.PI, 0);
    context.lineTo(0, 13);
    context.lineTo(-9, -2);
    context.stroke();
    context.beginPath();
    context.moveTo(-12, 9);
    context.quadraticCurveTo(0, 17, 12, 9);
    context.stroke();
  } else {
    context.beginPath();
    context.arc(-7, 0, 8, 0, Math.PI * 2);
    context.arc(5, -4, 9, 0, Math.PI * 2);
    context.arc(9, 6, 8, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

function downloadDataUrl(dataUrl: string, fileName: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = fileName;
  document.body.append(link);
  link.click();
  window.setTimeout(() => link.remove(), 1000);
}

export function ProofModal({
  open,
  sceneVersion,
  scene,
  terrainUrl,
  existingProof,
  locked,
  selectedFormat,
  onSelectFormat,
  onApprove,
  onClose,
}: ProofModalProps) {
  const [flattened, setFlattened] = useState<{ sceneVersion: string; data: string } | null>(null);
  const [proofError, setProofError] = useState<{ sceneVersion: string; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    if (existingProof) return;
    let active = true;
    Promise.resolve()
      .then(() => {
        if (active) setProofError(null);
        return flattenProof(scene, terrainUrl);
      })
      .then((result) => {
        if (active) setFlattened({ sceneVersion, data: result });
      })
      .catch((error: unknown) => {
        if (active) {
          setProofError({
            sceneVersion,
            message: error instanceof Error ? error.message : "The proof could not be prepared.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [open, sceneVersion, scene, terrainUrl, existingProof]);

  if (!open) return null;
  const displayProof = existingProof ?? (flattened?.sceneVersion === sceneVersion ? flattened.data : null);
  const currentError = proofError?.sceneVersion === sceneVersion ? proofError.message : null;
  const format = printFormats.find((item) => item.id === selectedFormat) ?? printFormats[0];

  function downloadManifest() {
    const manifest = new Blob([JSON.stringify(scene, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(manifest);
    const link = document.createElement("a");
    link.href = url;
    link.download = "worldbuilder-maps-scene.json";
    document.body.append(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="proof-modal" role="dialog" aria-modal="true" aria-labelledby="proof-title">
        <div className="proof-modal-header">
          <div className="proof-header-icon"><LockKeyhole size={17} /></div>
          <div><div className="eyebrow">THE FINAL CHECK</div><h2 id="proof-title">{locked ? "Your proof is locked." : "Ready to approve your proof?"}</h2></div>
          <button type="button" className="icon-button" aria-label="Close proof modal" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="proof-modal-content">
          <div className="proof-preview-column">
            <div className="proof-preview-frame">
              {!displayProof && !currentError && !existingProof && <div className="proof-loading"><span className="spinner" /> Flattening your map…</div>}
              {displayProof && <NextImage src={displayProof} alt="Watermark-free flattened map proof" width={1200} height={800} style={{height: "auto", objectFit: "contain"}} unoptimized />}
              {currentError && <p className="proof-error">{currentError}</p>}
            </div>
            <div className="proof-preview-caption"><span><CheckCircle2 size={14} /> WATERMARK-FREE PROOF</span><span>Full illustration resolution</span></div>
            <div className="proof-downloads">
              <button type="button" className="download-button" disabled={!displayProof} onClick={() => displayProof && downloadDataUrl(displayProof, "worldbuilder-maps-proof.png")}><Download size={15} /> Download PNG proof</button>
              <button type="button" className="download-button secondary" onClick={downloadManifest}><ArrowDownToLine size={15} /> Scene-graph JSON</button>
            </div>
          </div>
          <div className="proof-options">
            <div className="proof-step-label"><span>01</span> CHOOSE YOUR FORMAT</div>
            <p className="proof-description">A beautiful map deserves to live somewhere. Choose a print to see your estimated price.</p>
            <div className="format-options">
              {printFormats.map((item) => (
                <button type="button" key={item.id} className={`format-card ${selectedFormat === item.id ? "selected" : ""}`} disabled={locked} onClick={() => onSelectFormat(item.id)}>
                  <span className="format-icon"><Printer size={16} /></span>
                  <span className="format-copy"><b>{item.name}</b><small>{item.dimensions} · {item.note}</small></span>
                  <span className="format-price">${item.price}</span>
                  <span className="format-check">{selectedFormat === item.id && <Check size={11} />}</span>
                </button>
              ))}
            </div>
            <div className="price-summary"><span>Estimated print price</span><b>${format.price}.00 <small>USD</small></b></div>
            <p className="prototype-note">Local prototype estimate · shipping not included</p>
            {locked ? (
              <div className="approved-banner"><CheckCircle2 size={17} /><span><b>Proof approved</b><small>{format.name} · ${format.price}.00</small></span></div>
            ) : (
              <button type="button" className="approve-button" disabled={!displayProof} onClick={() => displayProof && onApprove(displayProof)}>
                <LockKeyhole size={15} /> Approve proof &amp; lock design <span>→</span>
              </button>
            )}
            <p className="lock-explanation">Approving locks this exact design. You can unlock it again any time.</p>
          </div>
        </div>
        <div className="proof-modal-footer"><span><LockKeyhole size={12} /> Proof approval only — no order is placed in this prototype.</span><button type="button" onClick={onClose}>{locked ? "Done" : "Keep editing"}</button></div>
      </section>
    </div>
  );
}
