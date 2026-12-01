"use client";

import { useEffect, useRef, useState } from "react";
import { copy } from "@/content/copy";
import Image from "next/image";
import { Compass, Download, RotateCw, Upload } from "lucide-react";
import { illustrateSketch } from "@/lib/terrainRenderer";
import type { MapStyle } from "@/types/map";

const uncropped = { top: 0, right: 0, bottom: 0, left: 0 };
type Edge = keyof typeof uncropped;

export function MapStudio() {
  const [rights, setRights] = useState(false);
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [name, setName] = useState("");
  const [turns, setTurns] = useState(0);
  const [crop, setCrop] = useState(uncropped);
  const [style, setStyle] = useState<MapStyle>("loremaster-ink");
  const [directions, setDirections] = useState("");
  const [result, setResult] = useState("");
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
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
      setRights(false); setPhoto(bitmap); setName(file.name); setCrop(uncropped); setTurns(0);
      setResult(""); setFinished(false);
    } catch { setError("Could not open that image."); }
    finally { setBusy(false); }
  }

  async function illustrate() {
    if (!photo || !canvas.current || busy) return;
    setBusy(true); setError("");
    try {
      const image = await illustrateSketch(canvas.current.toDataURL("image/png"), style, directions, rights);
      setResult(image); setFinished(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not illustrate this sketch."); }
    finally { setBusy(false); }
  }

  return <main className="atelier">
    <header><Compass aria-hidden="true" /> Map Maker Atelier</header>
    <h1>Illustrate your map</h1>
    <div className="workbench">
      <fieldset disabled={busy}>
        <legend>Sketch and style</legend>
        <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        <button onClick={() => picker.current?.click()}><Upload size={16}/>{photo ? "Replace sketch" : "Upload sketch"}</button>
        <small>{name || "PNG, JPG or WebP · up to 12 MB"}</small>
        {photo && <details><summary>Rotate and crop</summary>
          <button onClick={() => {setTurns((turns + 1) % 4); setCrop({top:crop.left,right:crop.top,bottom:crop.right,left:crop.bottom}); setFinished(false); setResult("");}}><RotateCw size={16}/> Rotate 90°</button>
          {(Object.keys(crop) as Edge[]).map(edge => <label key={edge}>{edge} trim · {crop[edge]}%
            <input type="range" min="0" max="90" value={crop[edge]} onChange={e => {
              const opposite = {left:"right",right:"left",top:"bottom",bottom:"top"} as const;
              setCrop({...crop,[edge]:Math.min(Number(e.target.value), 95 - crop[opposite[edge]])}); setFinished(false); setResult("");
            }}/>
          </label>)}
          <button onClick={() => {setCrop(uncropped); setTurns(0); setFinished(false); setResult("");}}>Reset framing</button>
        </details>}
        <label>Map style<select value={style} onChange={e => setStyle(e.target.value as MapStyle)}>
          <option value="loremaster-ink">Loremaster's Ink</option><option value="nautical-parchment">Nautical Parchment</option><option value="vibrant-watercolor">Vibrant Watercolor</option>
        </select></label>
        <label>Illustration directions (optional)<textarea rows={3} maxLength={800} value={directions} onChange={e => setDirections(e.target.value)} placeholder="Use blue only for water."/></label>
        <label><span><input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)}/> {copy.rights}</span></label>
        <button className="primary" disabled={!photo || !rights} onClick={illustrate}>Illustrate sketch</button>
        <small>Illustrating sends your prepared sketch and directions to OpenAI.</small>
      </fieldset>
      <section className="preview" aria-label="Map preview" onDragOver={e => e.preventDefault()} onDrop={e => {e.preventDefault(); void upload(e.dataTransfer.files[0]);}}>
        {result && <nav aria-label="Compare images"><button aria-pressed={!finished} onClick={() => setFinished(false)}>Sketch</button><button aria-pressed={finished} onClick={() => setFinished(true)}>Finished map</button></nav>}
        {!photo && <button className="drop" disabled={busy} onClick={() => picker.current?.click()}><Upload/> Drop your sketch here or browse</button>}
        <canvas ref={canvas} hidden={!photo || finished} aria-label="Prepared sketch"/>
        {result && finished && <Image src={result} alt="Finished illustrated map" unoptimized width={1536} height={1024}/>}
        {result && <a className="download" href={result} download={name.replace(/\.[^.]+$/, "")+"-illustrated.jpg"}><Download size={16}/> Download finished map</a>}
        {busy && <p role="status">Preparing your map…</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  </main>;
}
