"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { copy } from "@/content/copy";
import { SaveToAccount } from "@/components/account/SaveToAccount";
import Image from "next/image";
import Link from "next/link";
import { ArrowDownTrayIcon, ArrowPathIcon, ArrowUpTrayIcon, CameraIcon, PhotoIcon, PlusIcon, SparklesIcon } from "@heroicons/react/20/solid";
import { Alert, Button, Checkbox, Field, Input, Panel, Segmented, Select, Textarea, buttonClass, cx } from "@/components/ui";
import type { MapStyle } from "@/types/map";
import { personalizationLimits, type Draft, type DraftSettings, type DraftVersion, type Personalization } from "@/lib/draft";
import {
  assetUrl, cancelIllustration, createDraft, downloadUrl, encodeJpeg, fetchDraft, fetchGeneration, fetchSource, mapAllowance,
  illustrationAllowance, type IllustrationAllowance,
  draftWriter, type DraftWriter, prepareSource, requestIllustration, reviewLabels, saveDraft, saveDraftOnExit,
} from "@/lib/draft-client";

import { centeredFrame, frameRatios, fullFrame as uncropped } from "@/lib/framing";
import { PortraitCropper } from "./PortraitCropper";
import { OrderPrint } from "@/components/checkout/OrderPrint";
import { IllustrationProgress } from "@/components/IllustrationProgress";
import { StudioSteps, studioPanelId, type StudioStepKey } from "@/components/StudioSteps";


type SaveState = "" | "saving" | "saved" | "failed" | "conflict";
const saveRetryMs = 3000;
type RunningJob = { id: string; mode: "sketch" | "edit"; startedAt: number; cancelling: boolean };
const pollMs = 2500;

const snapshot = (style: MapStyle, settings: DraftSettings) => JSON.stringify({ style, settings });

const mapStyles = [
  ["loremaster-ink", "Loremaster’s Ink", "Traditional ink on aged parchment"],
  ["nautical-parchment", "Nautical Parchment", "Antique maritime chart"],
  ["vibrant-watercolor", "Vibrant Watercolor", "Luminous painted terrain"],
] as const satisfies readonly (readonly [MapStyle, string, string])[];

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
  const [framed, setFramed] = useState(false);
  const [compare, setCompare] = useState(false);
  const [comparison, setComparison] = useState(50);
  const [preparedPreview, setPreparedPreview] = useState("");
  const [artRatio, setArtRatio] = useState<number | null>(null);
  const [zoom, setZoom] = useState(100);
  const artwork = useRef<HTMLDivElement>(null);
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
  const [activeStep, setActiveStep] = useState<StudioStepKey>("upload");
  const [styleDone, setStyleDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState("");
  const [projectId, setProjectId] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("");
  const [job, setJob] = useState<RunningJob | null>(null);
  const [notice, setNotice] = useState("");
  const revision = useRef(0);
  // Created on first save (never during render, where randomness would block prerendering).
  const writer = useRef<DraftWriter | null>(null);
  const pageWriter = () => writer.current ??= draftWriter();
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
  // Release the previous sketch image and preview URL only when they are replaced. Next.js keeps the studio
  // hidden, with its state, after you leave it and shows it again on Back; effect cleanups run on hiding,
  // so releasing there would leave the restored studio drawing a closed image.
  const shown = useRef<{ photo: ImageBitmap | null; sourceUrl: string | null }>({ photo: null, sourceUrl: null });
  useEffect(() => {
    const previous = shown.current;
    if (previous.photo && previous.photo !== photo) previous.photo.close();
    if (previous.sourceUrl && previous.sourceUrl !== sourceUrl) URL.revokeObjectURL(previous.sourceUrl);
    shown.current = { photo, sourceUrl };
  }, [photo, sourceUrl]);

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
    setFramed(draft.versions.length > 0);
    // A restored map opens at its finished map, or else at cropping. Back from Stripe without paying
    // (?checkout=cancelled) opens the order form, with its choices and the cancelled notice.
    const backFromCheckout = new URLSearchParams(window.location.search).get("checkout") === "cancelled";
    setActiveStep(draft.versions.length > 0 ? (backFromCheckout ? "order" : "create") : "crop");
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
          setEditDirections(""); setShowOriginal(false); setFinished(true); setCompare(false); setZoom(100); setArtRatio(null);
          setActiveStep(current => current === "order" ? current : "create");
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
        // /create?new starts a blank map: the last draft is not restored (it stays saved).
        if (new URLSearchParams(window.location.search).has("new")) return;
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
          const draft = await saveDraft(projectId, revision.current, style, settings, pageWriter());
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

  // Changes made just before the page closes, or before the studio is left, are sent with a keepalive request.
  useEffect(() => {
    const flush = () => {
      const unsaved = pending.current;
      if (unsaved) saveDraftOnExit(unsaved.projectId, revision.current, unsaved.style, unsaved.settings, pageWriter());
    };
    window.addEventListener("pagehide", flush);
    // Leaving the studio by a link inside the site unmounts it without a pagehide; send unsaved changes then too.
    return () => { window.removeEventListener("pagehide", flush); flush(); };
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
    setPreparedPreview(sheet.toDataURL("image/jpeg", 0.85));
  }, [photo, crop, turns, landscape]);

  async function upload(file?: File) {
    if (!file || busy || restoring || job) return;
    if (photo && !window.confirm("Replace this sketch and start a new draft?")) return;
    setError(""); setNotice(""); setLimitError("");
    const allowance = await mapAllowance();
    if (!allowance.allowed) { setLimitError(allowance.error ?? ""); window.scrollTo({ top: 0 }); return; }
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      setError("Choose a PNG, JPG or WebP file up to 12 MB."); return;
    }
    setBusy(true);
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { setError("Could not open that image."); setBusy(false); return; }
    const initial: DraftSettings = { turns: 0, framing: bitmap.width > bitmap.height ? "landscape-crop" : "portrait-crop", crop: uncropped, directions, personalization: { title: "", subtitle: "" } };
    setProjectId(""); setSaveState(""); conflicted.current = false; pending.current = null;
    setSourceUrl(URL.createObjectURL(file)); setShowOriginal(false);
    setRights(false); setPhoto(bitmap); setName(file.name); setCrop(uncropped); setLandscape(bitmap.width > bitmap.height); setTurns(0);
    setPersonalization(initial.personalization);
    setEditDirections("");
    setFramed(false); setCompare(false); setActiveStep("crop"); setStyleDone(false);
    setVersions([]); setSelectedIndex(0); setFinished(false);
    try {
      const draft = await createDraft(await prepareSource(bitmap), file.name, style, initial);
      revision.current = draft.revision;
      lastSaved.current = snapshot(style, initial);
      setProjectId(draft.id);
      // The new map is now this browser's latest draft, so a reload should restore it.
      if (new URLSearchParams(window.location.search).has("new")) window.history.replaceState(window.history.state, "", "/create");
      setSaveState("saved");
    } catch (failure) {
      // The persistent notice below explains that this sketch is unsaved; the map limit says why.
      if ((failure as { status?: number }).status === 409) setLimitError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sampleSketch() {
    try {
      const response = await fetch("/showcase/emberfall-sketch.webp");
      if (!response.ok) throw new Error("Sample unavailable");
      const blob = await response.blob();
      await upload(new File([blob], "The Emberfall Isles.webp", { type: "image/webp" }));
    } catch { setError("Could not load the example sketch. Please try again."); }
  }

  // Today's illustrations (each illustration or edit uses one). Checked again whenever a job ends,
  // since a failed one is handed back.
  const [allowance, setAllowance] = useState<IllustrationAllowance | null>(null);
  // Bumped when the map is saved to an account, whose allowance may differ from this browser's.
  const [allowanceCheck, setAllowanceCheck] = useState(0);
  const outOfIllustrations = allowance !== null && allowance.remaining !== null && allowance.remaining <= 0;
  useEffect(() => {
    if (job) return;
    let current = true;
    void illustrationAllowance().then(next => { if (current) setAllowance(next); });
    return () => { current = false; };
  }, [job, allowanceCheck]);

  async function illustrate(mode: "sketch" | "edit") {
    if (busy || job || !rights || !projectId || outOfIllustrations) return;
    const sheet = canvas.current;
    if (mode === "sketch" && !sheet) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const started = mode === "sketch" && sheet
        ? await requestIllustration({ projectId, style, directions, personalization, rights, mode, image: await encodeJpeg(sheet) })
        : await requestIllustration({ projectId, style: selected.style, directions: editDirections, rights, mode, versionId: selected.id });
      setJob({ id: started.id, mode, startedAt: Date.now(), cancelling: false });
      setAllowance(current => current && { ...current, used: current.used + 1, remaining: current.remaining === null ? null : Math.max(0, current.remaining - 1) });
    } catch (err) {
      const limited = (err as { body?: { code?: string; limit?: IllustrationAllowance } }).body;
      if (limited?.code === "illustration_limit" && limited.limit) { setAllowance(limited.limit); return; }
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
  // The step chosen in the menu decides which controls the sidebar shows (see StudioSteps).
  // A step is checked once it is done: Upload with a sketch, Crop with the framing confirmed, Style when
  // they move on from it (Next: Create), Create once there is an illustration.
  const progress = !photo ? 1 : !framed ? 2 : versions.length ? 5 : !styleDone ? 3 : 4;
  const reachable = (key: StudioStepKey) => key === "upload" || (key === "crop" && Boolean(photo))
    || ((key === "style" || key === "create") && Boolean(photo) && framed) || (key === "order" && versions.length > 0);

  const view = showOriginal ? "original" : finished && selected ? "finished" : "prepared";
  const showView = (next: "original" | "prepared" | "finished") => {
    setCompare(false);
    setShowOriginal(next === "original");
    if (next !== "original") setFinished(next === "finished");
  };
  // The email this map is saved to (signed in, or saved by email), or null; set by SaveToAccount.
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [limitError, setLimitError] = useState("");
  // New map: refused with an explanation when the account already keeps the most maps it can;
  // otherwise confirmed first when this map is saved only to this browser.
  async function startNewMap() {
    setLimitError("");
    const allowance = await mapAllowance();
    if (!allowance.allowed) { setLimitError(allowance.error ?? ""); return; }
    if (!accountEmail && !window.confirm(copy.draft.newMapConfirm)) return;
    window.location.assign("/create?new");
  }
  const jumpTo = useRef<string | null>(null);
  const scrollToPending = () => {
    const element = jumpTo.current ? document.getElementById(jumpTo.current) : null;
    if (!element) return;
    jumpTo.current = null;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // On phones the sidebar sits under the preview, so bring the chosen step's controls into view.
    element.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "nearest" });
  };
  const resetTime = allowance ? new Date(allowance.resetsAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
  const choose = (key: StudioStepKey) => {
    setActiveStep(key);
    // The preview follows: the crop for the first three steps, the finished map for the last two.
    if (key === "create" || key === "order") { if (selected) showView("finished"); }
    else showView("prepared");
    jumpTo.current = studioPanelId(key);
  };  const goToOrder = () => choose("order");
  const illustrationsLeft = allowance && <IllustrationsLeft allowance={allowance} resetTime={resetTime}
    canOrder={versions.length > 0} onOrder={goToOrder} />;
  useEffect(() => { if (jumpTo.current) scrollToPending(); });
  const saveText = saveState === "saving" ? copy.draft.saving : saveState === "saved" ? copy.draft.saved : saveState === "failed" ? copy.draft.saveFailed : "";
  const step = (n: number, label: string) => <span className="flex items-center gap-2">
    <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-on-primary">{n}</span>{label}
  </span>;

  return <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{finished && selected ? "Your world, brought to life." : "Bring your world to life."}</h1>
        <p className="mt-2 text-sm text-muted">Transform your hand-drawn map into a beautifully illustrated fantasy world, worthy of the stories it holds.</p>
      </div>
      {projectId && <div className="flex flex-col items-start gap-2 sm:items-end">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p role="status" className={cx("text-sm", saveState === "failed" ? "text-danger" : "text-muted")}>{saveText}</p>
          <a href="/create?new" className={buttonClass("secondary", "md")} onClick={event => { event.preventDefault(); void startNewMap(); }}>
            <PlusIcon aria-hidden="true" className="-ml-0.5 size-5" />{copy.draft.newMap}</a>
        </div>
        <SaveToAccount projectId={projectId} onSaved={email => { setAccountEmail(email); setAllowanceCheck(check => check + 1); }} />
      </div>}
    </div>

    {limitError && <Alert tone="error" role="alert" className="mt-6">{limitError}{" "}
      <Link href="/account" className="font-medium underline underline-offset-2">Your maps</Link></Alert>}
    <StudioSteps selected={activeStep} progress={progress} reachable={reachable} onSelect={choose} />
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(18rem,3fr)]">
      {/* The sidebar shows the controls of the step chosen in the menu. Every panel stays mounted (hidden when
          not chosen), so choices such as the print options survive moving between steps. */}
      <aside className="min-w-0 space-y-4 lg:col-start-2 lg:row-start-1">
        <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        <input hidden ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />

        <div id={studioPanelId("upload")} tabIndex={-1} hidden={activeStep !== "upload"} className="scroll-mt-4 focus:outline-none">
          <Panel title={step(1, "Your sketch")} description="PNG, JPG or WebP · up to 12 MB"><fieldset disabled={locked} className="min-w-0">
            <legend className="sr-only">Upload</legend>
            <div className="grid gap-3">
              <Button variant={photo ? "secondary" : "primary"} onClick={() => picker.current?.click()}>
                <ArrowUpTrayIcon aria-hidden="true" className="-ml-0.5 size-5" />{photo ? "Replace sketch" : "Upload sketch"}
              </Button>
              <Button onClick={() => camera.current?.click()}><CameraIcon aria-hidden="true" className="-ml-0.5 size-5" /> Take a photo</Button>
              {!photo && <Button onClick={() => void sampleSketch()}>Try an example sketch</Button>}
            </div>
            {name && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><PhotoIcon aria-hidden="true" className="size-4 shrink-0" /><span className="truncate">{name}</span></p>}
            {photo && <Button variant="primary" className="mt-5 w-full" onClick={() => choose("crop")}>Next: Crop</Button>}
          </fieldset></Panel>
        </div>

        <div id={studioPanelId("crop")} tabIndex={-1} hidden={activeStep !== "crop"} className="scroll-mt-4 focus:outline-none">
          {photo && <Panel title={step(2, "Crop")} description="Drag the frame's corners, or move it, to choose what becomes your map."><fieldset disabled={locked} className="min-w-0 space-y-4">
            <legend className="sr-only">Crop</legend>
            <Field id="crop-orientation" label="Crop orientation">
              <Select id="crop-orientation" value={landscape ? "landscape" : "portrait"} onChange={e => {
                setFramed(false); setLandscape(e.target.value === "landscape"); setCrop(uncropped); setShowOriginal(false); setFinished(false);
              }}><option value="portrait">Portrait (2:3)</option><option value="landscape">Landscape (3:2)</option></Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => { setFramed(false); setTurns((turns + 1) % 4); setLandscape(!landscape);
                setCrop({ left: crop.bottom, top: crop.left, right: crop.top, bottom: crop.right }); setShowOriginal(false); setFinished(false); }}>
                <ArrowPathIcon aria-hidden="true" className="-ml-0.5 size-5" /> Rotate 90°</Button>
              <Button variant="soft" onClick={() => { setFramed(false); setCrop(uncropped); setShowOriginal(false); setFinished(false); }}>Reset crop</Button>
            </div>
            <p className="text-sm text-muted">Everything inside the frame will become part of your finished map.</p>
            <Button variant="primary" className="w-full" onClick={() => { setFramed(true); setShowOriginal(false); choose("style"); }}>{framed ? "Next: Style" : "Confirm framing"}</Button>
          </fieldset></Panel>}
        </div>

        <div id={studioPanelId("style")} tabIndex={-1} hidden={activeStep !== "style"} className="scroll-mt-4 focus:outline-none">
          <Panel title={step(3, "Artistic style")}><fieldset disabled={locked} className="min-w-0 space-y-5">
            <legend className="sr-only">Style</legend>
            {/* One preview of the chosen style, picked from a dropdown. */}
            <Field id="map-style" label="Map style">
              <Select id="map-style" value={style} onChange={e => setStyle(e.target.value as MapStyle)}>
                {mapStyles.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </Select>
            </Field>
            {(() => {
              const [id, label, description] = mapStyles.find(([key]) => key === style) ?? mapStyles[0];
              return <figure className="overflow-hidden rounded-lg border border-line bg-surface">
                <Image key={id} src={`/showcase/${id}.webp`} alt={`${label} example: ${description.toLowerCase()}`} width={1200} height={800}
                  className="aspect-[3/2] w-full object-cover" />
                <figcaption className="p-3"><span className="block font-semibold text-ink">{label}</span>
                  <span className="block text-sm text-muted">{description}</span></figcaption>
              </figure>;
            })()}
            <details className="border-t border-line pt-4"><summary className="cursor-pointer font-medium text-ink">Personalize your map</summary><div className="mt-4 space-y-4">
            <Field id="map-title" label="Map title (optional)">
              <Input id="map-title" value={personalization.title} maxLength={personalizationLimits.title}
                onChange={e => setPersonalization({ ...personalization, title: e.target.value })} placeholder="The Reedwater Reach" />
            </Field>
            <Field id="map-subtitle" label="Subtitle or dedication (optional)">
              <Input id="map-subtitle" value={personalization.subtitle} maxLength={personalizationLimits.subtitle}
                onChange={e => setPersonalization({ ...personalization, subtitle: e.target.value })} placeholder="Drawn for Ada, 2026" />
            </Field>
            <Field id="map-directions" label="Special instructions (optional)" hint={`${directions.length}/800`}>
              <Textarea id="map-directions" rows={3} maxLength={800} value={directions} onChange={e => setDirections(e.target.value)} placeholder="Preserve the original layout and add ornate borders." />
            </Field>
            <div className="flex flex-wrap gap-2">{["Preserve my original layout", "Add decorative borders", "Preserve handwritten place names", "Add a decorative compass"].map(preset => <button key={preset} type="button" className="rounded-full border border-line px-3 py-2 text-xs hover:border-primary" onClick={() => setDirections(value => value.includes(preset) ? value : [value, preset].filter(Boolean).join(". ").slice(0, 800))}>{preset}</button>)}</div></div></details>
            <Button variant="primary" className="w-full" onClick={() => { setStyleDone(true); choose("create"); }}>Next: Create</Button>
          </fieldset></Panel>
        </div>

        <div id={studioPanelId("create")} tabIndex={-1} hidden={activeStep !== "create"} className="space-y-4 scroll-mt-4 focus:outline-none">
          {selected && !job && <Panel title={selected.personalization.title || "Your finished map"}>
            <div className="grid gap-5">
              <div className="space-y-3">
                <a className={buttonClass("secondary", "lg", "w-full")} href={downloadUrl(selected.assetId, `v${selectedIndex + 1}`)} download>
                  <ArrowDownTrayIcon aria-hidden="true" className="size-5" /> Download preview</a>
                <p className="text-sm/5 text-muted">{copy.draft.downloadNote}</p>
              </div>
              <Field id="version" label="Illustration version">
                <Select id="version" disabled={locked} value={selectedIndex} onChange={e => { setSelectedIndex(Number(e.target.value)); setEditDirections(""); setZoom(100); setArtRatio(null); showView("finished"); }}>
                  {versions.map((version, index) => <option key={version.id} value={index}>
                    Version {index + 1} · {version.style.replaceAll("-", " ")}
                  </option>)}
                </Select>
              </Field>
              <form onSubmit={event => { event.preventDefault(); if (editDirections.trim()) void illustrate("edit"); }}>
                <fieldset disabled={locked || !rights} className="space-y-3">
                  <legend className="text-sm/6 font-semibold text-ink">Refine your map</legend>
                  <Field id="edit-directions" label="What should change?">
                    <Textarea id="edit-directions" rows={3} maxLength={800} value={editDirections}
                      onChange={event => setEditDirections(event.target.value)} placeholder="Rename Westhaven to Greywatch." />
                  </Field>
                  <Button type="submit" disabled={!editDirections.trim() || outOfIllustrations}>Apply changes</Button>
                </fieldset>
              </form>
              <Button variant="primary" className="w-full" onClick={() => choose("order")}>Next: Order a print</Button>
              <p className="border-t border-line pt-4 text-xs/5 text-muted">{copy.draft.note}</p>
            </div>
          </Panel>}
          <Panel title={step(4, selected ? "Create a new version" : "Create")}><fieldset disabled={locked} className="min-w-0 space-y-5">
            <legend className="sr-only">Create</legend>
            <Checkbox id="rights" checked={rights} onChange={e => setRights(e.target.checked)} label={copy.rights} />
            {illustrationsLeft}
            <Button variant={selected ? "secondary" : "primary"} size="lg" className="w-full" disabled={!photo || !framed || !rights || !projectId || outOfIllustrations} onClick={() => void illustrate("sketch")}>
              <SparklesIcon aria-hidden="true" className="-ml-0.5 size-5" /> {selected ? "Create another version" : "Create my map"}
            </Button>
            <p className="text-xs/5 text-muted">Illustrating sends your prepared sketch, title, subtitle and directions to OpenAI.</p>
          </fieldset></Panel>
        </div>

        <div id={studioPanelId("order")} tabIndex={-1} hidden={activeStep !== "order"} className="scroll-mt-4 focus:outline-none">
          {selected && projectId && <OrderPrint key={selected.id} projectId={projectId} versionId={selected.id}
            imageUrl={assetUrl(selected.assetId)} labelsReviewed={selected.labelsReviewed}
            onLabelsReviewed={value => void markReviewed(value)}/>}
        </div>
      </aside>

      <section aria-label="Map preview" className="min-w-0 space-y-6 max-lg:order-first lg:col-start-1 lg:row-start-1 lg:sticky lg:top-4" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void upload(e.dataTransfer.files[0]); }}>
        <div ref={artwork} className="rounded-xl bg-well p-4 ring-1 ring-line sm:p-6 fullscreen:overflow-auto">
          {photo && <div className="mb-4 flex justify-center">
            <Segmented label="Compare images" value={view} onChange={showView} options={[
              { value: "original", label: "Original photo" },
              { value: "prepared", label: "Prepared sketch" },
              { value: "finished", label: "Finished map", hidden: !selected },
            ]} />
          </div>}
          <div className="grid justify-items-center gap-4">
            {sourceUrl && showOriginal && <Image src={sourceUrl} alt="Original uploaded sketch" unoptimized width={photo?.width || 1} height={photo?.height || 1}
              className="h-auto max-h-[70vh] w-auto max-w-full rounded-md object-contain" />}
            {!photo && !restoring && <button type="button" disabled={busy} onClick={() => picker.current?.click()}
              className="flex min-h-72 w-full flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-line bg-surface/60 p-8 text-center hover:border-primary focus-visible:outline-2 focus-visible:outline-accent sm:min-h-96">
              <ArrowUpTrayIcon aria-hidden="true" className="size-10 text-muted" />
              <span className="text-base font-semibold text-ink">Start with a sketch</span>
              <span className="text-sm text-muted">A notebook doodle, pencil drawing or digital sketch. It doesn’t have to be perfect. Drag and drop or choose a file. PNG, JPG or WebP up to 12 MB.</span>
            </button>}
            {photo && !finished && !showOriginal && <PortraitCropper ratio={ratio} photo={photo} turns={turns} width={width} height={height} crop={crop} disabled={locked} onChange={next => { setCrop(next); setFramed(false); }}/>}
            <canvas ref={canvas} hidden aria-label="Prepared sketch"/>
            {selected && finished && !showOriginal && !job && !compare && <div className="w-full overflow-auto"><div className="mx-auto w-full" style={{width: `${zoom}%`}}><Image src={assetUrl(selected.assetId)} alt="Finished illustrated map" unoptimized width={1024} height={1536}
              onLoad={e => setArtRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} className={cx("h-auto rounded-md shadow-lg ring-1 ring-line mx-auto", zoom === 100 ? "max-h-[75vh] w-auto max-w-full" : "w-full max-w-none")} /></div></div>}
            {selected && finished && !showOriginal && !job && <div className="flex flex-wrap justify-center gap-2"><Button onClick={() => { setZoom(100); setCompare(value => !value); }}>{compare ? "Finished map" : "Compare with sketch"}</Button><Button onClick={() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); else void artwork.current?.requestFullscreen?.().catch(() => {}); }}>Fullscreen</Button>{!compare && <label className="flex items-center gap-2 text-sm">Zoom <input type="range" aria-label="Artwork zoom" min={100} max={250} value={zoom} onChange={e => setZoom(Number(e.target.value))}/></label>}</div>}
            {compare && selected && sourceUrl && finished && !showOriginal && !job && <div className="w-full space-y-3"><div className="relative overflow-hidden rounded-md"><Image src={assetUrl(selected.assetId)} alt="Finished map" unoptimized width={1024} height={1536} className="h-auto w-full" style={{aspectRatio: artRatio ?? "auto", objectFit: "contain"}}/><Image src={preparedPreview || sourceUrl} alt="Prepared sketch" unoptimized width={photo?.width || 1} height={photo?.height || 1} className="absolute inset-0 h-full w-full object-contain bg-well" style={{clipPath: `inset(0 ${100-comparison}% 0 0)`}}/><div aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-white" style={{left: `${comparison}%`}}/></div><label className="block text-sm text-muted">Current prepared sketch / finished map<input aria-label="Before and after comparison" className="block w-full" type="range" min={0} max={100} value={comparison} onChange={e => setComparison(Number(e.target.value))}/></label></div>}
            {restoring && <p role="status" className="py-16 text-sm text-muted">{copy.draft.restoring}</p>}
            {busy && <p role="status" className="text-sm text-muted">Preparing your map…</p>}
            {job && <IllustrationProgress mode={job.mode} startedAt={job.startedAt} cancelling={job.cancelling} onCancel={() => void cancel()} />}
          </div>
        </div>

        {notice && <Alert role="status">{notice}</Alert>}
        {error && <Alert tone="error" role="alert">{error}</Alert>}
        {photo && !projectId && !busy && !restoring && <Alert tone="error" role="alert">{copy.draft.unsaved}</Alert>}


      </section>
    </div>
  </main>;
}

// Today's illustrations, under the buttons that use one. Near or at the limit it says that ordering a
// print gives more straight away, and asks whether they are close to ordering.
function IllustrationsLeft({ allowance, resetTime, canOrder, onOrder }: {
  allowance: IllustrationAllowance; resetTime: string; canOrder: boolean; onOrder: () => void;
}) {
  const { remaining, limit } = allowance;
  if (remaining === null || limit === null) return <p className="text-sm text-muted">No daily illustration limit on this account.</p>;
  if (remaining > 1) return <p className="text-sm text-muted">{remaining} of {limit} illustrations left today. Each new illustration or change uses one.</p>;
  const order = canOrder
    ? <button type="button" onClick={onOrder} className="font-medium text-accent underline underline-offset-2">Order a print</button>
    : "Order a print";
  if (remaining === 1) return <p className="text-sm text-muted">1 illustration left today. {order} and you get {limit} more straight away.</p>;
  return <Alert tone="warning" role="status" title="You've used today's illustrations">
    <p>Close to ordering and need more changes? {order} of this map and you get {limit} more straight away. Otherwise they start again {resetTime} (midnight Eastern).</p>
  </Alert>;
}
