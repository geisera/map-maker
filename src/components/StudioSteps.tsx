"use client";

import { CheckIcon } from "@heroicons/react/20/solid";
import { cx } from "@/components/ui";

export type StudioStepKey = "upload" | "crop" | "style" | "create" | "order";
export const studioSteps: { key: StudioStepKey; label: string }[] = [
  { key: "upload", label: "Upload" },
  { key: "crop", label: "Crop" },
  { key: "style", label: "Style" },
  { key: "create", label: "Create" },
  { key: "order", label: "Order" },
];
export const studioPanelId = (key: StudioStepKey) => `studio-${key}`;

// The studio's menu of steps (template: progress-bars "simple"). It chooses which controls the sidebar
// shows, and shows progress: a bar per step filled up to the furthest step reached (progress), with a
// check on finished steps. Steps not reached yet can't be chosen.
export function StudioSteps({ selected, progress, reachable, onSelect }: {
  selected: StudioStepKey; progress: number;
  reachable: (key: StudioStepKey) => boolean; onSelect: (key: StudioStepKey) => void;
}) {
  const index = studioSteps.findIndex(step => step.key === selected);
  return <nav aria-label="Creation steps" className="mt-6">
    <p className="text-sm font-medium text-ink">Step {index + 1} of {studioSteps.length}<span className="text-muted"> · {studioSteps[index].label}</span></p>
    <ol className="mt-3 grid grid-cols-5 gap-1.5 sm:gap-4">
      {studioSteps.map((step, i) => {
        const n = i + 1;
        const done = n < progress;
        const here = step.key === selected;
        const open = reachable(step.key);
        const state = here ? "shown" : done ? "completed" : open ? "not finished" : "not available yet";
        return <li key={step.key}>
          <button type="button" disabled={!open} aria-current={here ? "step" : undefined} aria-controls={studioPanelId(step.key)}
            aria-label={`${step.label}, ${state}`} onClick={() => onSelect(step.key)}
            className={cx("group block w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:cursor-default",
              here ? "text-primary" : open ? "text-ink hover:text-primary" : "text-muted")}>
            <span aria-hidden="true" className={cx("block h-1 w-full rounded-full", here ? "bg-primary" : n <= progress ? "bg-primary/50" : "bg-line")} />
            <span className="mt-2 flex items-center gap-1.5 text-sm font-medium sm:text-base">
              <span aria-hidden="true" className={cx("hidden size-5 shrink-0 items-center justify-center rounded-full text-xs tabular-nums min-[420px]:flex",
                done ? "bg-primary text-on-primary" : here ? "ring-2 ring-primary text-primary" : "ring-1 ring-line text-muted")}>
                {done ? <CheckIcon className="size-3.5" /> : n}
              </span>
              <span className={cx("truncate", here ? "font-semibold" : open && "underline-offset-4 group-hover:underline")}>{step.label}</span>
            </span>
          </button>
        </li>;
      })}
    </ol>
  </nav>;
}
