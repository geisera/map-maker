"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { copy } from "@/content/copy";
import Image from "next/image";
import { Camera, Compass, Download, RotateCw, Upload } from "lucide-react";
import type { MapStyle } from "@/types/map";
import { personalizationLimits, type Draft, type DraftSettings, type DraftVersion, type Personalization } from "@/lib/draft";
import {
  assetUrl, cancelIllustration, createDraft, downloadUrl, encodeJpeg, fetchDraft, fetchGeneration, fetchSource,
  prepareSource, requestIllustration, reviewLabels, saveDraft, saveDraftOnExit,
} from "@/lib/draft-client";

import { centeredFrame, frameRatios, fullFrame as uncropped } from "@/lib/framing";
import { PortraitCropper } from "./PortraitCropper";
import { OrderPrint } from "@/components/checkout/OrderPrint";
import { IllustrationProgress } from "@/components/IllustrationProgress";


type SaveState = "" | "saving" | "saved" | "failed" | "conflict";
const saveRetryMs = 3000;
type RunningJob = { id: string; mode: "sketch" | "edit"; startedAt: number; cancelling: boolean };
const pollMs = 2500;

const snapshot = (style: MapStyle, settings: DraftSettings) => JSON.stringify({ style, settings });

export function MapStudio() {
  const [rights, setRights] = useState(false);
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [name, setName] = useState("");
  const [turns, setTurns] = useState(0);
  const [landscape, setLandscape] = useState(false);
  const ratio = landscape ? frameRatios.landscape : frameRatios.portrait;
  const [customCrop, setCrop] = useState(uncropped);
  const [sourceUrl, setSourceUrl] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const width = photo ? (turns % 2 ? photo.height : photo.width) : 2;
  const height = photo ? (turns % 2 ? photo.width : photo.height) : 3;
  const crop = useMemo(() => {
    const w = 100 - customCrop.left - customCrop.right;
    const h = 100 - customCrop.top - customCrop.bottom;
    const inset = centeredFrame(width * w, height * h, ratio);
    return { left: customCrop.left + inset.left * w / 100, right: customCrop.right + inset.right * w / 100,
      top: customCrop.top + inset.top * h / 100, bottom: customCrop.bottom + inset.bottom * h / 100 };
  }, [width, height, customCrop, ratio]);
  const [style, setStyle] = useState<MapStyle>("loremaster-ink");
  const [editDirections, setEditDirections] = useState("");
  const [directions, setDirections] = useState("");
  const [personalization, setPersonalization] = useState<Personalization>({ title: "", subtitle: "" });
  const [versions, setVersions] = useState<DraftVersion[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selected = versions[selectedIndex];
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState("");
  const [projectId, setProjectId] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("");
  const [job, setJob] = useState<RunningJob | null>(null);
  const [notice, setNotice] = useState("");
  const revision = useRef(0);
  const lastSaved = useRef("");
  const saveQueue = useRef(Promise.resolve());
  const pending = useRef<{ projectId: string; style: MapStyle; settings: DraftSettings; next: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const conflicted = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const settings = useMemo<DraftSettings>(() => ({ turns, framing: landscape ? "landscape-crop" : "portrait-crop", crop: customCrop, directions, personalization }),
    [turns, landscape, customCrop, directions, personalization]);
  useEffect(() => () => { if (sourceUrl) URL.revokeObjectURL(sourceUrl); }, [sourceUrl]);
  useEffect(() => () => photo?.close(), [photo]);

  function applyDraft(draft: Draft) {
    const mapStyle = draft.style as MapStyle;
    setProjectId(draft.id);
    revision.current = draft.revision;
    lastSaved.current = snapshot(mapStyle, draft.settings);
    setName(draft.title);
    setStyle(mapStyle);
    setTurns(draft.settings.turns);
    setLandscape(["landscape", "landscape-crop"].includes(draft.settings.framing));
    setCrop(["custom", "portrait-crop", "landscape-crop"].includes(draft.settings.framing) ? draft.settings.crop : uncropped);
    setDirections(draft.settings.directions);
    setPersonalization(draft.settings.personalization);
    setRights(draft.rightsConfirmed);
    setVersions(draft.versions);
    setSelectedIndex(Math.max(0, draft.versions.length - 1));
    setFinished(draft.versions.length > 0);
    // An illustration that was still running when the page closed resumes here.
    const running = draft.runningGeneration;
    setJob(running ? { id: running.id, mode: running.mode, startedAt: Date.parse(running.startedAt) || Date.now(), cancelling: false } : null);
  }

  // Follow the running job until it succeeds, fails or is cancelled.
  const jobId = job?.id;
  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const state = await fetchGeneration(jobId);
        if (stopped) return;
        if (state.status === "running") { timer = setTimeout(check, pollMs); return; }
        setJob(null);
        if (state.status === "succeeded" && state.version) {
          const version = state.version;
          setVersions(previous => {
            const next = previous.some(item => item.id === version.id) ? previous : [...previous, version];
            setSelectedIndex(next.findIndex(item => item.id === version.id));
            return next;
          });
          setEditDirections(""); setShowOriginal(false); setFinished(true);
        } else if (state.status === "cancelled") {
          setNotice(copy.draft.cancelled);
        } else {
          setError(state.error || copy.generationFailed);
        }
      } catch {
        if (!stopped) timer = setTimeout(check, pollMs * 2);
      }
    };
    timer = setTimeout(check, pollMs);
    return () => { stopped = true; clearTimeout(timer); };
  }, [jobId]);

  // Restore the latest draft owned by this browser.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const draft = await fetchDraft();
        if (!draft || cancelled) return;
        const blob = await fetchSource(draft);
        const bitmap = await createImageBitmap(blob);
        if (cancelled) { bitmap.close(); return; }
        setPhoto(bitmap);
        setSourceUrl(URL.createObjectURL(blob));
        applyDraft(draft);
        setSaveState("saved");
      } catch {
        if (!cancelled) setError(copy.draft.restoreFailed);
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Save framing, style, directions and personalization shortly after they change. Saves run one at a time.
  // A failed save retries every few seconds; a conflict with another tab stops saving until reload.
  useEffect(() => {
    if (!projectId || restoring || conflicted.current) return;
    const next = snapshot(style, settings);
    pending.current = next === lastSaved.current ? null : { projectId, style, settings, next };
    if (!pending.current) return;
    const timer = setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        if (next === lastSaved.current) return;
        setSaveState("saving");
        try {
          const draft = await saveDraft(projectId, revision.current, style, settings);
          revision.current = draft.revision;
          lastSaved.current = next;
          if (pending.current?.next === next) pending.current = null;
          setSaveState("saved");
        } catch (err) {
          if (err instanceof Error && "status" in err && err.status === 409) {
            conflicted.current = true;
            pending.current = null;
            setSaveState("conflict");
            setError(err.message);
          } else {
            setSaveState("failed");
            setTimeout(() => setRetry(count => count + 1), saveRetryMs);
          }
        }
      });
    }, 600);
    return () => clearTimeout(timer);
  }, [projectId, restoring, style, settings, retry]);

  // Changes made just before the page closes are sent with a keepalive request.
  useEffect(() => {
    const flush = () => {
      const unsaved = pending.current;
      if (unsaved) saveDraftOnExit(unsaved.projectId, revision.current, unsaved.style, unsaved.settings);
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  useEffect(() => {
    const sheet = canvas.current;
    if (!photo || !sheet) return;
    const width = turns % 2 ? photo.height : photo.width;
    const height = turns % 2 ? photo.width : photo.height;
    const cropWidth = width * (100 - crop.left - crop.right) / 100;
    const unit = Math.max(1, Math.round(Math.min(512, cropWidth / (landscape ? 3 : 2))));
    sheet.width = unit * (landscape ? 3 : 2);
    sheet.height = unit * (landscape ? 2 : 3);
    const scale = sheet.width / cropWidth;
    const ctx = sheet.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.scale(scale, scale);
    ctx.translate(width * (.5 - crop.left / 100), height * (.5 - crop.top / 100));
    ctx.rotate(turns * Math.PI / 2);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
  }, [photo, crop, turns, landscape]);

  async function upload(file?: File) {
    if (!file || busy || restoring || job) return;
    setError(""); setNotice("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      setError("Choose a PNG, JPG or WebP file up to 12 MB."); return;
    }
    setBusy(true);
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { setError("Could not open that image."); setBusy(false); return; }
    const initial: DraftSettings = { turns: 0, framing: "portrait-crop", crop: uncropped, directions, personalization: { title: "", subtitle: "" } };
    setProjectId(""); setSaveState(""); conflicted.current = false; pending.current = null;
    setSourceUrl(URL.createObjectURL(file)); setShowOriginal(false);
    setRights(false); setPhoto(bitmap); setName(file.name); setCrop(uncropped); setLandscape(false); setTurns(0);
    setPersonalization(initial.personalization);
    setEditDirections("");
    setVersions([]); setSelectedIndex(0); setFinished(false);
    try {
      const draft = await createDraft(await prepareSource(bitmap), file.name, style, initial);
      revision.current = draft.revision;
      lastSaved.current = snapshot(style, initial);
      setProjectId(draft.id);
      setSaveState("saved");
    } catch {
      // The persistent notice below explains that this sketch is unsaved.
    } finally {
      setBusy(false);
    }
  }

  async function illustrate(mode: "sketch" | "edit") {
    if (busy || job || !rights || !projectId) return;
    const sheet = canvas.current;
    if (mode === "sketch" && !sheet) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const started = mode === "sketch" && sheet
        ? await requestIllustration({ projectId, style, directions, personalization, rights, mode, image: await encodeJpeg(sheet) })
        : await requestIllustration({ projectId, style: selected.style, directions: editDirections, rights, mode, versionId: selected.id });
      setJob({ id: started.id, mode, startedAt: Date.now(), cancelling: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish the illustration.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!job || job.cancelling) return;
    setJob({ ...job, cancelling: true });
    try {
      const state = await cancelIllustration(job.id);
      // A job that finished first is picked up by the next status check.
      if (state.status === "cancelled") { setJob(null); setNotice(copy.draft.cancelled); }
    } catch (err) {
      setJob({ ...job, cancelling: false });
      setError(err instanceof Error ? err.message : copy.generationFailed);
    }
  }

  async function markReviewed(labelsReviewed: boolean) {
    const target = selected;
    const update = (value: boolean) => setVersions(previous => previous.map(version =>
      version.id === target.id ? { ...version, labelsReviewed: value } : version));
    update(labelsReviewed);
    try { await reviewLabels(target.id, labelsReviewed); }
    catch (err) {
      update(!labelsReviewed);
      setError(err instanceof Error ? err.message : copy.draft.reviewFailed);
    }
  }

  const locked = busy || restoring || job !== null;
  return <main className="atelier">
    <header><Compass aria-hidden="true" /> Map Maker Atelier</header>
    <h1>Illustrate your map</h1>
    <div className="workbench">
      <fieldset disabled={locked}>
        <legend>Sketch and style</legend>
        <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        <button onClick={() => picker.current?.click()}><Upload size={16}/>{photo ? "Replace sketch" : "Upload sketch"}</button>
        <input hidden ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        <button onClick={() => camera.current?.click()}><Camera size={16}/> Take a photo</button>
        <small>{name || "PNG, JPG or WebP · up to 12 MB"}</small>
        {photo && <>
          <label>Crop orientation<select value={landscape ? "landscape" : "portrait"} onChange={e => {
            setLandscape(e.target.value === "landscape"); setCrop(uncropped); setShowOriginal(false); setFinished(false);
          }}><option value="portrait">Portrait (2:3)</option><option value="landscape">Landscape (3:2)</option></select></label>
          <button onClick={() => { setTurns((turns + 1) % 4); setLandscape(!landscape);
            setCrop({ left: crop.bottom, top: crop.left, right: crop.top, bottom: crop.right }); setShowOriginal(false); setFinished(false); }}><RotateCw size={16}/> Rotate 90°</button>
          <button onClick={() => { setCrop(uncropped); setShowOriginal(false); setFinished(false); }}>Reset crop</button>
        </>}
        <label>Map style<select value={style} onChange={e => setStyle(e.target.value as MapStyle)}>
          <option value="loremaster-ink">Loremaster&apos;s Ink</option><option value="nautical-parchment">Nautical Parchment</option><option value="vibrant-watercolor">Vibrant Watercolor</option>
        </select></label>
        <label>Map title (optional)<input value={personalization.title} maxLength={personalizationLimits.title}
          onChange={e => setPersonalization({ ...personalization, title: e.target.value })} placeholder="The Reedwater Reach"/></label>
        <label>Subtitle or dedication (optional)<input value={personalization.subtitle} maxLength={personalizationLimits.subtitle}
          onChange={e => setPersonalization({ ...personalization, subtitle: e.target.value })} placeholder="Drawn for Ada, 2026"/></label>
        <label>Illustration directions (optional)<textarea rows={3} maxLength={800} value={directions} onChange={e => setDirections(e.target.value)} placeholder="Use blue only for water."/></label>
        <label><span><input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)}/> {copy.rights}</span></label>
        <button className="primary" disabled={!photo || !rights || !projectId} onClick={() => void illustrate("sketch")}>Illustrate sketch</button>
        <small>Illustrating sends your prepared sketch, title, subtitle and directions to OpenAI.</small>
        {projectId && <small role="status">{saveState === "saving" ? copy.draft.saving : saveState === "saved" ? copy.draft.saved : saveState === "failed" ? copy.draft.saveFailed : ""}</small>}
      </fieldset>
      <section className="preview" aria-label="Map preview" onDragOver={e => e.preventDefault()} onDrop={e => {e.preventDefault(); void upload(e.dataTransfer.files[0]);}}>
        {photo && <nav aria-label="Compare images">
          <button aria-pressed={showOriginal} onClick={() => setShowOriginal(true)}>Original photo</button>
          <button aria-pressed={!showOriginal && !finished} onClick={() => { setShowOriginal(false); setFinished(false); }}>Prepared sketch</button>
          {selected && <button aria-pressed={!showOriginal && finished} onClick={() => { setShowOriginal(false); setFinished(true); }}>Finished map</button>}
        </nav>}
        {sourceUrl && showOriginal && <Image src={sourceUrl} alt="Original uploaded sketch" unoptimized width={photo?.width || 1} height={photo?.height || 1}/>}
        {!photo && !restoring && <button className="drop" disabled={busy} onClick={() => picker.current?.click()}><Upload/> Drop your sketch here or browse</button>}
        {photo && !finished && !showOriginal && <PortraitCropper ratio={ratio} photo={photo} turns={turns} width={width} height={height} crop={crop} disabled={locked} onChange={setCrop}/>}
        <canvas ref={canvas} hidden aria-label="Prepared sketch"/>
        {selected && finished && !showOriginal && <>
          <label>Illustration version
            <select disabled={locked} value={selectedIndex} onChange={e => { setSelectedIndex(Number(e.target.value)); setEditDirections(""); }}>
              {versions.map((version, index) => <option key={version.id} value={index}>
                Version {index + 1} · {version.style.replaceAll("-", " ")}
              </option>)}
            </select>
          </label>
          <small>{copy.draft.note}</small>
          <Image src={assetUrl(selected.assetId)} alt="Finished illustrated map" unoptimized width={1024} height={1536}/>
          <form onSubmit={event => {
            event.preventDefault();
            if (editDirections.trim()) void illustrate("edit");
          }}>
            <fieldset disabled={locked || !rights}>
              <legend>Edit this map</legend>
              <label>What should change?
                <textarea rows={3} maxLength={800} value={editDirections}
                  onChange={event => setEditDirections(event.target.value)}
                  placeholder="Rename Westhaven to Greywatch." />
              </label>
              <button disabled={!editDirections.trim()}>Apply edit</button>
            </fieldset>
          </form>
          <label><input type="checkbox" checked={selected.labelsReviewed} onChange={e => void markReviewed(e.target.checked)}/> I checked the place names against my sketch.</label>
          <a className="download" href={downloadUrl(selected.assetId, `v${selectedIndex + 1}`)} download><Download size={16}/> Download finished map</a>
          {projectId && !job && <OrderPrint key={selected.id} projectId={projectId} versionId={selected.id} imageUrl={assetUrl(selected.assetId)} labelsReviewed={selected.labelsReviewed}/>}
        </>}
        {restoring && <p role="status">{copy.draft.restoring}</p>}
        {busy && <p role="status">Preparing your map…</p>}
        {job && <IllustrationProgress mode={job.mode} startedAt={job.startedAt} cancelling={job.cancelling} onCancel={() => void cancel()} />}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {photo && !projectId && !busy && !restoring && <p role="alert">{copy.draft.unsaved}</p>}
      </section>
    </div>
  </main>;
}
