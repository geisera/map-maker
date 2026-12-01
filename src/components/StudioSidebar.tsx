"use client";

import { useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import {
  Check,
  ChevronDown,
  FileImage,
  ImagePlus,
  Layers2,
  LoaderCircle,
  Palette,
  Sparkles,
  Upload,
} from "lucide-react";
import type { MapStyle } from "@/types/map";

const styles: { id: MapStyle; name: string; note: string; swatches: string[] }[] = [
  {
    id: "loremaster-ink",
    name: "Loremaster's Ink",
    note: "Fine-line classic",
    swatches: ["#6e735c", "#c5bd9f", "#e7dfc8"],
  },
  {
    id: "nautical-parchment",
    name: "Aged Nautical Parchment",
    note: "Antique & weathered",
    swatches: ["#766448", "#b8a47f", "#e3d3ad"],
  },
  {
    id: "vibrant-watercolor",
    name: "Vibrant Watercolor",
    note: "Rich pigments",
    swatches: ["#597968", "#b0aa77", "#dfc88e"],
  },
];

interface StudioSidebarProps {
  style: MapStyle;
  sketchUrl: string | null;
  fileName: string | null;
  sketchOpacity: number;
  converting: boolean;
  locked: boolean;
  onStyleChange: (style: MapStyle) => void;
  onFileLoaded: (dataUrl: string, name: string) => void;
  onLoadSample: () => void;
  onOpacityChange: (value: number) => void;
  onConvert: () => void;
}

export function StudioSidebar({
  style,
  sketchUrl,
  fileName,
  sketchOpacity,
  converting,
  locked,
  onStyleChange,
  onFileLoaded,
  onLoadSample,
  onOpacityChange,
  onConvert,
}: StudioSidebarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  function readFile(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setUploadError("Choose a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setUploadError("Sketches must be smaller than 12 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setUploadError(null);
        onFileLoaded(reader.result, file.name);
      } else {
        setUploadError("The sketch could not be read.");
      }
    };
    reader.onerror = () => setUploadError("The sketch could not be read.");
    reader.readAsDataURL(file);
  }

  return (
    <aside className="left-sidebar">
      <div className="sidebar-heading">
        <div className="section-title"><span className="step-number">01</span> YOUR SKETCH</div>
        <span className="step-complete"><Check size={12} /> READY</span>
      </div>

      <div
        className={`upload-zone ${dragging ? "dragging" : ""} ${sketchUrl ? "has-sketch" : ""}`}
        aria-disabled={locked}
        onDragOver={(event) => {
          if (locked) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!locked) readFile(event.dataTransfer.files[0]);
        }}
        onClick={() => {
          if (!locked) inputRef.current?.click();
        }}
        role="button"
        tabIndex={locked ? -1 : 0}
        onKeyDown={(event) => {
          if (!locked && (event.key === "Enter" || event.key === " ")) inputRef.current?.click();
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          hidden
          disabled={locked}
          onChange={(event) => readFile(event.target.files?.[0])}
        />
        {sketchUrl ? (
          <>
            <Image className="upload-preview" src={sketchUrl} alt="Sketch preview" fill sizes="250px" unoptimized />
            <span className="upload-overlay"><ImagePlus size={16} /> Replace sketch</span>
          </>
        ) : (
          <>
            <span className="upload-icon"><Upload size={19} strokeWidth={1.6} /></span>
            <span className="upload-title">Drop your sketch here</span>
            <span className="upload-subtitle">or <b>browse files</b></span>
            <span className="upload-formats">PNG · JPG · WEBP&nbsp; / &nbsp;12 MB MAX</span>
          </>
        )}
      </div>
      {uploadError && <p className="upload-error">{uploadError}</p>}

      <button type="button" className="sample-button" disabled={locked} onClick={onLoadSample}>
        <span className="sample-thumb"><FileImage size={16} /></span>
        <span><b>Load sample sketch</b><small>Try the Shattered Isles</small></span>
        <span className="sample-arrow">↗</span>
      </button>
      {fileName && <div className="file-name"><Check size={12} /> {fileName}</div>}

      <div className="sidebar-rule" />
      <div className="section-title"><span className="step-number">02</span> HOUSE STYLE</div>
      <div className="style-list">
        {styles.map((item, index) => (
          <button
            type="button"
            key={item.id}
            className={`style-card ${style === item.id ? "selected" : ""}`}
            aria-pressed={style === item.id}
            disabled={locked}
            onClick={() => onStyleChange(item.id)}
          >
            <span className={`style-art style-art-${index}`}>
              <span className="style-art-land" />
              <span className="style-art-hill" />
              <span className="style-art-line" />
            </span>
            <span className="style-copy"><b>{item.name}</b><small>{item.note}</small></span>
            <span className="style-radio">{style === item.id && <i />}</span>
          </button>
        ))}
      </div>

      <button type="button" className="convert-button" disabled={!sketchUrl || converting || locked} onClick={onConvert}>
        {converting ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
        {converting ? "Preparing your map…" : "Illustrate sketch"}
        {!converting && <span className="convert-arrow">→</span>}
      </button>

      <div className="sidebar-rule sidebar-rule-tight" />
      <div className="slider-heading">
        <span><Layers2 size={15} /> SKETCH OVERLAY</span>
        <span className="slider-value">{sketchOpacity}%</span>
      </div>
      <input
        className="opacity-slider"
        aria-label="Sketch overlay opacity"
        type="range"
        min="0"
        max="100"
        value={sketchOpacity}
        disabled={!sketchUrl || locked}
        onChange={(event) => onOpacityChange(Number(event.target.value))}
        style={{ "--range-progress": `${sketchOpacity}%` } as CSSProperties}
      />
      <div className="slider-labels"><span>Styled terrain</span><span>Original sketch</span></div>
      <div className="layers-card">
        <div className="layers-card-heading"><Palette size={14} /> ACTIVE LAYERS <ChevronDown size={13} /></div>
        <div className="layer-row"><span className="layer-swatch terrain-swatch" /><span>Terrain illustration</span><span className="layer-eye">●</span></div>
        <div className="layer-row"><span className="layer-swatch vector-swatch" /><span>Labels &amp; markers</span><span className="layer-eye">●</span></div>
      </div>
      <div className="sidebar-bottom-note"><span className="local-dot" /> Illustrate sketch sends your sketch to OpenAI.</div>
    </aside>
  );
}
