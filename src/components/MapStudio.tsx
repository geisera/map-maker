"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Compass,
  LockKeyhole,
  Map,
  Sparkles,
  UnlockKeyhole,
} from "lucide-react";
import Link from "next/link";
import { ChatPanel } from "@/components/ChatPanel";
import { MapCanvas, type MapTool } from "@/components/MapCanvas";
import { ProofModal, type PrintFormatId } from "@/components/ProofModal";
import { StudioSidebar } from "@/components/StudioSidebar";
import { createSampleSketch } from "@/lib/sampleSketch";
import { illustrateSketch, renderTerrainStyle } from "@/lib/terrainRenderer";
import type { LabelKind, MapEditResponse, MapItem, MapScene, MapStyle } from "@/types/map";

const initialItems: MapItem[] = [
  { id: "label-crownfall", type: "label", kind: "capital", text: "Crownfall", x: 54, y: 48, size: 19 },
  { id: "label-oakhaven", type: "label", kind: "town", text: "Oakhaven", x: 32, y: 66, size: 16 },
  { id: "label-greenmarch", type: "label", kind: "region", text: "The Greenmarch", x: 49, y: 31, size: 17 },
  { id: "label-sapphire", type: "label", kind: "water", text: "Sapphire Sea", x: 79, y: 75, size: 17 },
  { id: "pin-mountain-north", type: "landmark", kind: "mountain", x: 53, y: 23 },
  { id: "pin-mountain-west", type: "landmark", kind: "mountain", x: 27, y: 41 },
  { id: "pin-castle", type: "landmark", kind: "castle", x: 48, y: 50 },
  { id: "pin-forest", type: "landmark", kind: "forest", x: 68, y: 63 },
  { id: "pin-port", type: "landmark", kind: "port", x: 83, y: 48 },
];

const initialScene: MapScene = {
  schemaVersion: 1,
  title: "The Shattered Isles",
  style: "tolkien-ink",
  sourceImage: null,
  sketchOpacity: 0,
  items: initialItems,
};
const sampleSketch = createSampleSketch();
let itemIdCounter = 0;

function makeId(): string {
  itemIdCounter += 1;
  return `map-item-${itemIdCounter}`;
}

function toolKind(tool: Exclude<MapTool, "select">): MapItem["type"] {
  return ["mountain", "castle", "port", "forest"].includes(tool) ? "landmark" : "label";
}

const labelsForStyle: Record<MapStyle, string> = {
  "tolkien-ink": "Tolkien Ink",
  "nautical-parchment": "Aged Nautical Parchment",
  "vibrant-watercolor": "Vibrant Watercolor",
};

export function MapStudio() {
  const [scene, setScene] = useState<MapScene>(() => ({
    ...initialScene,
    sourceImage: sampleSketch,
  }));
  const [sceneRevision, setSceneRevision] = useState(0);
  const [terrainUrl, setTerrainUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>("Shattered Isles · sample sketch");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<MapTool>("select");
  const [converting, setConverting] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [approvedScene, setApprovedScene] = useState<MapScene | null>(null);
  const [approvedProof, setApprovedProof] = useState<string | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<PrintFormatId>("rag");
  const [proofOpen, setProofOpen] = useState(false);
  const conversionId = useRef(0);

  const locked = approvedScene !== null;
  const shownScene = approvedScene ?? scene;
  const sceneKey = String(sceneRevision);
  const selectedItem = useMemo(
    () => scene.items.find((item) => item.id === selectedId),
    [scene.items, selectedId],
  );

  function updateScene(updater: (current: MapScene) => MapScene) {
    setScene(updater);
    setSceneRevision((current) => current + 1);
  }

  const convertSource = useCallback(async (source: string, style: MapStyle, illustrate = false) => {
    const requestId = ++conversionId.current;
    setConverting(true);
    setErrorMessage(null);
    try {
      const result = await (illustrate ? illustrateSketch : renderTerrainStyle)(source, style);
      if (requestId === conversionId.current) setTerrainUrl(result);
    } catch (error) {
      if (requestId === conversionId.current) {
        setErrorMessage(error instanceof Error ? error.message : "The terrain could not be styled.");
      }
    } finally {
      if (requestId === conversionId.current) setConverting(false);
    }
  }, []);

  const loadSample = useCallback(() => {
    if (locked) return;
    const sample = createSampleSketch();
    updateScene((current) => ({ ...initialScene, style: current.style, sourceImage: sample, sketchOpacity: 0 }));
    setFileName("Shattered Isles · sample sketch");
    void convertSource(sample, scene.style);
  }, [convertSource, locked, scene.style]);

  useEffect(() => {
    const requestId = ++conversionId.current;
    let active = true;
    renderTerrainStyle(sampleSketch, initialScene.style)
      .then((result) => {
        if (active && requestId === conversionId.current) setTerrainUrl(result);
      })
      .catch((error: unknown) => {
        if (active && requestId === conversionId.current) {
          setErrorMessage(error instanceof Error ? error.message : "The terrain could not be styled.");
        }
      })
      .finally(() => {
        if (active && requestId === conversionId.current) setConverting(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function handleFileLoaded(dataUrl: string, name: string) {
    if (locked) return;
    conversionId.current += 1;
    setConverting(false);
    updateScene((current) => ({ ...current, title: name.replace(/\.[^.]+$/, ""), items: [], sourceImage: dataUrl, sketchOpacity: 0 }));
    setTerrainUrl(null);
    setFileName(name);
    setSelectedId(null);
    void convertSource(dataUrl, scene.style);
    setErrorMessage(null);
  }

  function handleAdd(itemTool: Exclude<MapTool, "select">, x: number, y: number) {
    if (locked) return;
    const type = toolKind(itemTool);
    const item: MapItem =
      type === "label"
        ? {
            id: makeId(),
            type: "label",
            kind: itemTool as LabelKind,
            text: `New ${itemTool}`,
            x,
            y,
            size: itemTool === "region" ? 17 : 15,
          }
        : { id: makeId(), type: "landmark", kind: itemTool as "mountain" | "castle" | "port" | "forest", x, y };
    updateScene((current) => ({ ...current, items: [...current.items, item] }));
    setSelectedId(item.id);
    setTool("select");
  }

  function handleMove(id: string, x: number, y: number) {
    if (locked) return;
    updateScene((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === id ? { ...item, x, y } : item)),
    }));
  }

  function handleRename(id: string, text: string) {
    if (locked) return;
    updateScene((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === id && item.type === "label" ? { ...item, text } : item)),
    }));
  }

  function deleteSelected() {
    if (!selectedId || locked) return;
    updateScene((current) => ({ ...current, items: current.items.filter((item) => item.id !== selectedId) }));
    setSelectedId(null);
  }

  function handleApplyCommand(response: MapEditResponse): string | null {
    if (locked) return "Unlock the approved proof before making more edits.";
    const { command } = response;
    switch (command.action) {
      case "rename": {
        const found = scene.items.find(
          (item) => item.type === "label" && item.text.toLowerCase() === command.from.toLowerCase(),
        );
        if (!found) return `I couldn’t find a place named “${command.from}”. Try a name already on the map.`;
        handleRename(found.id, command.to);
        return null;
      }
      case "add": {
        const positions: Record<string, { x: number; y: number }> = {
          north: { x: 50, y: 19 },
          northern: { x: 50, y: 19 },
          south: { x: 50, y: 81 },
          southern: { x: 50, y: 81 },
          east: { x: 80, y: 50 },
          eastern: { x: 80, y: 50 },
          west: { x: 20, y: 50 },
          western: { x: 20, y: 50 },
          center: { x: 50, y: 50 },
          centre: { x: 50, y: 50 },
        };
        const point = positions[command.direction ?? ""] ?? { x: 50, y: 50 };
        const item: MapItem = {
          id: makeId(),
          type: "label",
          kind: command.kind,
          text: command.text,
          x: point.x,
          y: point.y,
          size: command.kind === "region" ? 17 : 15,
        };
        updateScene((current) => ({ ...current, items: [...current.items, item] }));
        return null;
      }
      case "region_size":
        updateScene((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.type === "label" && item.kind === "region" ? { ...item, size: command.size } : item,
          ),
        }));
        return null;
      case "set_style":
        updateScene((current) => ({ ...current, style: command.style }));
        if (scene.sourceImage) void convertSource(scene.sourceImage, command.style);
        return null;
      case "help":
        return null;
    }
  }

  function handleApprove(proof: string) {
    setApprovedScene({ ...scene, items: scene.items.map((item) => ({ ...item })) });
    setApprovedProof(proof);
    setErrorMessage(null);
  }

  function unlockProof() {
    setApprovedScene(null);
    setApprovedProof(null);
    setProofOpen(false);
    setErrorMessage("Proof unlocked. Your design is editable again.");
  }

  return (
    <main className="studio-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Map Maker home">
          <span className="brand-mark"><Compass size={21} strokeWidth={1.6} /></span>
          <span className="brand-name">map<span>maker</span><small>ATELIER</small></span>
        </Link>
        <div className="topbar-divider" />
        <div className="project-switcher"><Map size={15} /><span>{scene.title}</span></div>
        <div className="topbar-crumb"><span>/</span> MAP STUDIO</div>
        <div className="topbar-spacer" />
        <div className="save-label"><span /> LOCAL DRAFT</div>
        {locked ? (
          <button type="button" className="topbar-approve approved" onClick={() => setProofOpen(true)}>
            <Check size={15} /> PROOF APPROVED
          </button>
        ) : (
          <button type="button" className="topbar-approve" disabled={!terrainUrl || converting} onClick={() => setProofOpen(true)}>
            <Sparkles size={15} /> APPROVE PROOF <span>→</span>
          </button>
        )}
      </header>

      <div className="studio-grid">
        <StudioSidebar
          style={scene.style}
          sketchUrl={scene.sourceImage}
          fileName={fileName}
          sketchOpacity={scene.sketchOpacity}
          converting={converting}
          locked={locked}
          onStyleChange={(style) => {
            updateScene((current) => ({ ...current, style }));
            if (scene.sourceImage) void convertSource(scene.sourceImage, style);
          }}
          onFileLoaded={handleFileLoaded}
          onLoadSample={loadSample}
          onOpacityChange={(value) => updateScene((current) => ({ ...current, sketchOpacity: value }))}
          onConvert={() => {
            if (scene.sourceImage) void convertSource(scene.sourceImage, scene.style, true);
          }}
        />
        <MapCanvas
          terrainUrl={terrainUrl}
          sketchUrl={scene.sourceImage}
          sketchOpacity={scene.sketchOpacity}
          items={scene.items}
          tool={tool}
          selectedId={selectedId}
          locked={locked}
          onToolChange={setTool}
          onSelect={setSelectedId}
          onAdd={handleAdd}
          onMove={handleMove}
          onRename={handleRename}
          onDelete={deleteSelected}
        />
        <ChatPanel locked={locked} onApplyCommand={handleApplyCommand} />
      </div>

      <footer className="global-footer">
        <span><span className="footer-brand-dot" /> MAP MAKER <b>ATELIER</b> <span className="copyright">© 2025</span></span>
        <span className="footer-center">MADE FOR WORLDS WORTH GETTING LOST IN</span>
        <span className="footer-right"><span className="local-dot" /> MAP MAKER STUDIO</span>
      </footer>

      {errorMessage && (
        <div className={`toast ${errorMessage.includes("unlocked") ? "toast-success" : ""}`} role="status">
          {errorMessage.includes("unlocked") ? <UnlockKeyhole size={15} /> : <Sparkles size={15} />}
          {errorMessage}
          <button type="button" aria-label="Dismiss message" onClick={() => setErrorMessage(null)}>×</button>
        </div>
      )}

      {locked && (
        <button type="button" className="unlock-floating" onClick={unlockProof}>
          <UnlockKeyhole size={14} /> Unlock to edit
        </button>
      )}

      {selectedItem && !locked && (
        <div className="selection-status" role="status">
          Selected: <b>{selectedItem.type === "label" ? selectedItem.text : `${selectedItem.kind} marker`}</b>
        </div>
      )}

      <ProofModal
        open={proofOpen}
        sceneVersion={sceneKey}
        scene={shownScene}
        terrainUrl={terrainUrl}
        existingProof={approvedProof}
        locked={locked}
        selectedFormat={selectedFormat}
        onSelectFormat={setSelectedFormat}
        onApprove={handleApprove}
        onClose={() => setProofOpen(false)}
      />
      <div className="sr-only" aria-live="polite">{locked ? "Proof approved and locked." : `Style: ${labelsForStyle[scene.style]}.`}</div>
      {locked && <div className="locked-watermark"><LockKeyhole size={12} /> APPROVED PROOF LOCKED</div>}
    </main>
  );
}
