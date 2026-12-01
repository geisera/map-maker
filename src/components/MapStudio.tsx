"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { copy } from "@/content/copy";
import Image from "next/image";
import { Camera, Compass, Download, RotateCw, Upload } from "lucide-react";
import { illustrateSketch } from "@/lib/terrainRenderer";
import type { MapStyle } from "@/types/map";

import { centeredFrame, frameRatios, fullFrame as uncropped } from "@/lib/framing";

type Framing = "custom" | keyof typeof frameRatios;
type Edge = keyof typeof uncropped;

type IllustrationVersion = {
  image: string;
  style: MapStyle;
  labelsReviewed: boolean;
};

export function MapStudio() {
  const [rights, setRights] = useState(false);
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [name, setName] = useState("");
  const [turns, setTurns] = useState(0);
  const [customCrop, setCrop] = useState(uncropped);
  const [framing, setFraming] = useState<Framing>("custom");
  const [sourceUrl, setSourceUrl] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const crop = useMemo(() => photo && framing !== "custom"
    ? centeredFrame(turns % 2 ? photo.height : photo.width, turns % 2 ? photo.width : photo.height, frameRatios[framing])
    : customCrop, [photo, framing, turns, customCrop]);
  const [style, setStyle] = useState<MapStyle>("loremaster-ink");
  const [editDirections, setEditDirections] = useState("");
  const [directions, setDirections] = useState("");
  const [versions, setVersions] = useState<IllustrationVersion[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selected = versions[selectedIndex];
  const result = selected?.image;
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (sourceUrl) URL.revokeObjectURL(sourceUrl); }, [sourceUrl]);
  useEffect(() => () => photo?.close(), [photo]);

  useEffect(() => {
    const sheet = canvas.current;
    if (!photo || !sheet) return;
    const width = turns % 2 ? photo.height : photo.width;
    const height = turns % 2 ? photo.width : photo.height;
    const scale = Math.min(1, 2048 / Math.max(width, height));
    sheet.width = Math.max(1, Math.round(width * scale * (100 - crop.left - crop.right) / 100));
    sheet.height = Math.max(1, Math.round(height * scale * (100 - crop.top - crop.bottom) / 100));
    const ctx = sheet.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.scale(scale, scale);
    ctx.translate(width * (.5 - crop.left / 100), height * (.5 - crop.top / 100));
    ctx.rotate(turns * Math.PI / 2);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
  }, [photo, crop, turns]);

  async function upload(file?: File) {
    if (!file || busy) return;
    setError("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      setError("Choose a PNG, JPG or WebP file up to 12 MB."); return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      setSourceUrl(URL.createObjectURL(file)); setShowOriginal(false); setFraming("custom");
      setRights(false); setPhoto(bitmap); setName(file.name); setCrop(uncropped); setTurns(0);
      setEditDirections("");
      setVersions([]); setSelectedIndex(0); setFinished(false);
    } catch { setError("Could not open that image."); }
    finally { setBusy(false); }
  }

  async function illustrate(source: string, mapStyle: MapStyle, instructions: string, mode: "sketch" | "edit") {
    if (busy || !rights) return;
    setBusy(true); setError("");
    try {
      const image = await illustrateSketch(source, mapStyle, instructions, rights, mode);
      setVersions(previous => [...previous, { image, style: mapStyle, labelsReviewed: false }]);
      setSelectedIndex(versions.length);
      setEditDirections("");
      setShowOriginal(false);
      setFinished(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish the illustration.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="atelier">
    <header><Compass aria-hidden="true" /> Map Maker Atelier</header>
    <h1>Illustrate your map</h1>
    <div className="workbench">
      <fieldset disabled={busy}>
        <legend>Sketch and style</legend>
        <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        <button onClick={() => picker.current?.click()}><Upload size={16}/>{photo ? "Replace sketch" : "Upload sketch"}</button>
        <input hidden ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        <button onClick={() => camera.current?.click()}><Camera size={16}/> Take a photo</button>
        <small>{name || "PNG, JPG or WebP · up to 12 MB"}</small>
        {photo && <details><summary>Rotate and crop</summary>
          <button onClick={() => {setShowOriginal(false); setTurns((turns + 1) % 4); setCrop({top:customCrop.left,right:customCrop.top,bottom:customCrop.right,left:customCrop.bottom}); setFinished(false);}}><RotateCw size={16}/> Rotate 90°</button>
          <label>Frame shape<select value={framing} onChange={e => {
            setFraming(e.target.value as Framing); setShowOriginal(false); setFinished(false);
          }}>
            <option value="custom">Free trim</option><option value="square">Square (1:1)</option>
            <option value="portrait">Portrait (2:3)</option><option value="landscape">Landscape (3:2)</option>
          </select></label>
          {framing === "custom" && (Object.keys(crop) as Edge[]).map(edge => <label key={edge}>{edge} trim · {crop[edge]}%
            <input type="range" min="0" max="90" value={crop[edge]} onChange={e => {
              const opposite = {left:"right",right:"left",top:"bottom",bottom:"top"} as const;
              setShowOriginal(false); setCrop({...crop,[edge]:Math.min(Number(e.target.value), 95 - crop[opposite[edge]])}); setFinished(false);
            }}/>
          </label>)}
          <button onClick={() => {setFraming("custom"); setShowOriginal(false); setCrop(uncropped); setTurns(0); setFinished(false);}}>Reset framing</button>
        </details>}
        <label>Map style<select value={style} onChange={e => setStyle(e.target.value as MapStyle)}>
          <option value="loremaster-ink">Loremaster's Ink</option><option value="nautical-parchment">Nautical Parchment</option><option value="vibrant-watercolor">Vibrant Watercolor</option>
        </select></label>
        <label>Illustration directions (optional)<textarea rows={3} maxLength={800} value={directions} onChange={e => setDirections(e.target.value)} placeholder="Use blue only for water."/></label>
        <label><span><input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)}/> {copy.rights}</span></label>
        <button className="primary" disabled={!photo || !rights} onClick={() => { if (canvas.current) void illustrate(canvas.current.toDataURL("image/png"), style, directions, "sketch"); }}>Illustrate sketch</button>
        <small>Illustrating sends your prepared sketch and directions to OpenAI.</small>
      </fieldset>
      <section className="preview" aria-label="Map preview" onDragOver={e => e.preventDefault()} onDrop={e => {e.preventDefault(); void upload(e.dataTransfer.files[0]);}}>
        {photo && <nav aria-label="Compare images">
          <button aria-pressed={showOriginal} onClick={() => setShowOriginal(true)}>Original photo</button>
          <button aria-pressed={!showOriginal && !finished} onClick={() => { setShowOriginal(false); setFinished(false); }}>Prepared sketch</button>
          {result && <button aria-pressed={!showOriginal && finished} onClick={() => { setShowOriginal(false); setFinished(true); }}>Finished map</button>}
        </nav>}
        {sourceUrl && showOriginal && <Image src={sourceUrl} alt="Original uploaded sketch" unoptimized width={photo?.width || 1} height={photo?.height || 1}/>}
        {!photo && <button className="drop" disabled={busy} onClick={() => picker.current?.click()}><Upload/> Drop your sketch here or browse</button>}
        <canvas ref={canvas} hidden={!photo || finished || showOriginal} aria-label="Prepared sketch"/>
        {selected && finished && !showOriginal && <>
          <label>Illustration version
            <select disabled={busy} value={selectedIndex} onChange={e => { setSelectedIndex(Number(e.target.value)); setEditDirections(""); }}>
              {versions.map((version, index) => <option key={index} value={index}>
                Version {index + 1} · {version.style.replaceAll("-", " ")}
              </option>)}
            </select>
          </label>
          <small>Versions stay in this tab until you reload or replace the sketch.</small>
          <Image src={result} alt="Finished illustrated map" unoptimized width={1536} height={1024}/>
          <form onSubmit={event => {
            event.preventDefault();
            if (editDirections.trim()) void illustrate(selected.image, selected.style, editDirections, "edit");
          }}>
            <fieldset disabled={busy || !rights}>
              <legend>Edit this map</legend>
              <label>What should change?
                <textarea rows={3} maxLength={800} value={editDirections}
                  onChange={event => setEditDirections(event.target.value)}
                  placeholder="Rename Westhaven to Greywatch." />
              </label>
              <button disabled={!editDirections.trim()}>Apply edit</button>
            </fieldset>
          </form>
          <label><input type="checkbox" checked={selected.labelsReviewed} onChange={e => {
            const labelsReviewed = e.target.checked;
            setVersions(previous => previous.map((version, index) =>
              index === selectedIndex ? { ...version, labelsReviewed } : version
            ));
          }}/> I checked the place names against my sketch.</label>
        </>}
        {result && finished && !showOriginal && <a className="download" href={result} download={name.replace(/\.[^.]+$/, "")+`-v${selectedIndex + 1}-illustrated.jpg`}><Download size={16}/> Download finished map</a>}
        {busy && <p role="status">Preparing your map…</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  </main>;
}
