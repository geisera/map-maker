"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { copy, progressCopy } from "@/content/copy";

const stageMs = 7000;
const factMs = 12000;

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// A cartographer's desk drawing itself while the illustration runs: the coast inks in, peaks and
// trees appear, a ship crosses and the compass turns. Motion stops under prefers-reduced-motion.
function DrawingDesk() {
  return <svg className="desk" viewBox="0 0 320 200" aria-hidden="true" focusable="false">
    <rect className="desk-paper" x="6" y="6" width="308" height="188" rx="6" />
    <rect className="desk-border" x="16" y="16" width="288" height="168" rx="3" />
    <path className="desk-water" d="M30 150 Q 60 140 90 150 T 150 150 T 210 150 T 270 150 T 300 150" />
    <path className="desk-coast" pathLength="1"
      d="M40 120 C 55 80 85 60 120 66 C 150 72 160 46 196 50 C 232 54 250 80 262 104 C 274 128 248 146 214 140 C 180 134 168 150 132 148 C 96 146 64 150 40 120 Z" />
    <g className="desk-peaks">
      <path d="M150 112 l12 -22 l12 22" /><path d="M168 112 l14 -28 l14 28" /><path d="M188 112 l10 -18 l10 18" />
    </g>
    <g className="desk-trees">
      <circle cx="92" cy="104" r="5" /><circle cx="102" cy="98" r="5" /><circle cx="84" cy="96" r="5" />
      <circle cx="226" cy="112" r="4" /><circle cx="234" cy="104" r="4" />
    </g>
    <g className="desk-town"><rect x="118" y="88" width="8" height="8" /><path d="M116 88 l6 -6 l6 6" /></g>
    <g className="desk-ship"><path d="M0 0 h18 l-4 6 h-10 z" /><path d="M9 0 v-12 l7 8 h-7" /></g>
    <g className="desk-compass">
      <circle r="16" /><path d="M0 -14 L4 0 L0 14 L-4 0 Z" /><path d="M-14 0 L0 -3 L14 0 L0 3 Z" />
    </g>
    <path className="desk-quill" d="M0 0 l26 -26 c4 -4 10 -2 8 4 l-30 24 z" />
  </svg>;
}

export function IllustrationProgress({ mode, startedAt, cancelling, onCancel }: {
  mode: "sketch" | "edit"; startedAt: number; cancelling: boolean; onCancel: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const running = now - startedAt;
  const stages = progressCopy.stages[mode];
  // Stages hold on the last one rather than looping, so the text never suggests the job restarted.
  const stage = stages[Math.min(stages.length - 1, Math.floor(running / stageMs))];
  const fact = progressCopy.facts[Math.floor(running / factMs) % progressCopy.facts.length];

  return <div className="job">
    <DrawingDesk />
    <p role="status">{cancelling ? copy.draft.cancelling : copy.draft.illustrating}</p>
    {!cancelling && <p className="job-stage" aria-hidden="true">
      <span key={stage}>{stage}…</span> <span className="job-time">{elapsed(running)} {progressCopy.elapsed}</span>
    </p>}
    <figure className="job-fact">
      <figcaption>{progressCopy.factHeading}</figcaption>
      <p key={fact}>{fact}</p>
    </figure>
    <button type="button" disabled={cancelling} onClick={onCancel}><X size={16}/> {copy.draft.cancel}</button>
  </div>;
}
