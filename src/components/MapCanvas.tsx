"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import {
  Anchor,
  Castle,
  Circle,
  Crown,
  Mountain,
  Trees,
  Trash2,
} from "lucide-react";
import type { LandmarkKind, MapItem, PlaceLabel } from "@/types/map";

export type MapTool = "select" | "capital" | "town" | "region" | "water" | LandmarkKind;

interface MapCanvasProps {
  terrainUrl: string | null;
  sketchUrl: string | null;
  sketchOpacity: number;
  items: MapItem[];
  tool: MapTool;
  selectedId: string | null;
  locked: boolean;
  onToolChange: (tool: MapTool) => void;
  onSelect: (id: string | null) => void;
  onAdd: (tool: Exclude<MapTool, "select">, x: number, y: number) => void;
  onMove: (id: string, x: number, y: number) => void;
  onRename: (id: string, text: string) => void;
  onDelete: () => void;
}

const tools: { id: MapTool; label: string; icon: typeof Crown }[] = [
  { id: "select", label: "Select", icon: Circle },
  { id: "capital", label: "Capital", icon: Crown },
  { id: "town", label: "Town", icon: Circle },
  { id: "region", label: "Region", icon: Trees },
  { id: "water", label: "Water", icon: Anchor },
  { id: "mountain", label: "Mountain", icon: Mountain },
  { id: "castle", label: "Castle", icon: Castle },
  { id: "port", label: "Port", icon: Anchor },
  { id: "forest", label: "Forest", icon: Trees },
];

function LandmarkMark({ kind }: { kind: LandmarkKind }) {
  const common = { size: 19, strokeWidth: 1.8 };
  if (kind === "mountain") return <Mountain {...common} />;
  if (kind === "castle") return <Castle {...common} />;
  if (kind === "port") return <Anchor {...common} />;
  return <Trees {...common} />;
}

function labelStyle(item: PlaceLabel) {
  const styles = {
    capital: "map-label-capital",
    town: "map-label-town",
    region: "map-label-region",
    water: "map-label-water",
  };
  return styles[item.kind];
}

function itemName(item: MapItem): string {
  return item.type === "label" ? item.text : `${item.kind} marker`;
}

export function MapCanvas({
  terrainUrl,
  sketchUrl,
  sketchOpacity,
  items,
  tool,
  selectedId,
  locked,
  onToolChange,
  onSelect,
  onAdd,
  onMove,
  onRename,
  onDelete,
}: MapCanvasProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const draggingId = useRef<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [zoom, setZoom] = useState(100);

  function getPosition(event: React.PointerEvent | React.MouseEvent) {
    const bounds = mapRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    return {
      x: Math.max(2, Math.min(98, ((event.clientX - bounds.left) / bounds.width) * 100)),
      y: Math.max(2, Math.min(98, ((event.clientY - bounds.top) / bounds.height) * 100)),
    };
  }

  function handleMapClick(event: React.MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("[data-map-item]")) return;
    if (tool !== "select" && !locked) {
      const position = getPosition(event);
      if (position) onAdd(tool, position.x, position.y);
    } else {
      onSelect(null);
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!draggingId.current || locked) return;
    const position = getPosition(event);
    if (position) onMove(draggingId.current, position.x, position.y);
  }

  function finishEditing() {
    if (editingId && draft.trim()) onRename(editingId, draft.trim());
    setEditingId(null);
  }

  return (
    <section className="workspace-main" aria-label="Map workspace">
      <div className="workspace-heading">
        <div>
          <div className="eyebrow">THE CARTOGRAPHER&apos;S TABLE</div>
          <h1>Your world, taking shape.</h1>
          <p>Click to place · drag to arrange · double-click a name to edit</p>
        </div>
        <div className="workspace-actions">
          <span className="save-status"><span /> Editing locally</span>
          <button
            type="button"
            className="icon-button delete-button"
            title="Delete selected item"
            aria-label="Delete selected item"
            disabled={!selectedId || locked}
            onClick={onDelete}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="canvas-toolbar">
        <div className="tool-list" role="toolbar" aria-label="Map tools">
          {tools.map(({ id, label, icon: ToolIcon }) => (
            <button
              type="button"
              key={id}
              title={label}
              aria-label={`${label} tool`}
              aria-pressed={tool === id}
              disabled={locked}
              className={`tool-button ${tool === id ? "active" : ""}`}
              onClick={() => onToolChange(id)}
            >
              <ToolIcon size={16} strokeWidth={1.8} />
            </button>
          ))}
        </div>
        <div className="canvas-hint">
          <span className="shortcut-key">⌘</span>
          <span>+ drag to pan</span>
          <span className="hint-divider" />
          <span>100%</span>
        </div>
      </div>

      <div className="map-stage-wrap">
        <div className="map-frame">
          <div
            ref={mapRef}
            className={`map-stage ${tool !== "select" && !locked ? "placing" : ""}`}
            style={{ transform: `scale(${zoom / 100})` }}
            onClick={handleMapClick}
            onPointerMove={handlePointerMove}
            onPointerUp={() => {
              draggingId.current = null;
            }}
            onPointerLeave={() => {
              draggingId.current = null;
            }}
            onKeyDown={(event) => {
              if ((event.key === "Backspace" || event.key === "Delete") && selectedId && !locked) {
                event.preventDefault();
                onDelete();
              }
            }}
            tabIndex={0}
            aria-label="Interactive fantasy map canvas"
          >
            {terrainUrl ? (
              <Image className="terrain-layer" src={terrainUrl} alt="Styled terrain base layer" fill sizes="100vw" unoptimized />
            ) : (
              <div className="empty-terrain">Preparing your map…</div>
            )}
            {sketchUrl && (
              <Image
                className="sketch-layer"
                src={sketchUrl}
                alt="Original sketch overlay"
                fill
                sizes="100vw"
                unoptimized
                style={{ opacity: sketchOpacity / 100 }}
              />
            )}
            <div className="map-vignette" aria-hidden="true" />
            <div className="map-compass" aria-hidden="true">
              <span>N</span>
              <div className="compass-rose"><i /><b /></div>
              <small>W&nbsp;&nbsp;&nbsp; E</small>
              <span>S</span>
            </div>
            <div className="map-scale" aria-hidden="true"><span /> 200 leagues</div>
            {items.map((item) => {
              const isSelected = selectedId === item.id;
              return (
                <div
                  key={item.id}
                  data-map-item
                  className={`map-item ${isSelected ? "selected" : ""} ${locked ? "locked" : ""}`}
                  style={{ left: `${item.x}%`, top: `${item.y}%` }}
                  onPointerDown={(event) => {
                    if (locked) return;
                    event.stopPropagation();
                    draggingId.current = item.id;
                    onSelect(item.id);
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(item.id);
                  }}
                  onDoubleClick={(event) => {
                    if (item.type !== "label" || locked) return;
                    event.stopPropagation();
                    setDraft(item.text);
                    setEditingId(item.id);
                  }}
                  title={locked ? itemName(item) : `${itemName(item)} · drag to move`}
                >
                  {item.type === "landmark" ? (
                    <span className={`map-pin map-pin-${item.kind}`}>
                      <LandmarkMark kind={item.kind} />
                    </span>
                  ) : editingId === item.id ? (
                    <input
                      autoFocus
                      className={`map-label-edit ${labelStyle(item)}`}
                      value={draft}
                      aria-label={`Edit ${item.text}`}
                      onChange={(event) => setDraft(event.target.value)}
                      onBlur={finishEditing}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") finishEditing();
                        if (event.key === "Escape") setEditingId(null);
                      }}
                      onPointerDown={(event) => event.stopPropagation()}
                    />
                  ) : (
                    <span
                      className={`map-label ${labelStyle(item)}`}
                      style={{ fontSize: `${item.size}px` }}
                    >
                      {item.kind === "capital" && <Crown size={13} strokeWidth={2} />}
                      {item.text}
                    </span>
                  )}
                  {isSelected && !locked && editingId !== item.id && (
                    <span className="selection-dot" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="map-caption">
          <span><span className="caption-dot" /> TERRAIN <span className="caption-plus">+</span> VECTOR LAYERS</span>
          <span>Drag labels to reposition · Double-click to edit</span>
        </div>
      </div>

      <div className="canvas-footer">
        <div className="zoom-controls">
          <button type="button" aria-label="Zoom out" disabled={zoom <= 70} onClick={() => setZoom((current) => Math.max(70, current - 10))}>−</button>
          <span>{zoom}%</span>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 140} onClick={() => setZoom((current) => Math.min(140, current + 10))}>+</button>
        </div>
        <div className="canvas-footer-right"><span>{items.length} map elements</span><span className="footer-divider" /><span>24 × 18 in canvas</span></div>
      </div>
    </section>
  );
}
