"use client";

import { CheckIcon } from "@heroicons/react/20/solid";
import { cx } from "@/components/ui";

export type StudioStep = { label: string; target: string };
export const studioSteps: StudioStep[] = [
  { label: "Upload", target: "studio-upload" },
  { label: "Frame", target: "studio-frame" },
  { label: "Style", target: "studio-style" },
  { label: "Create", target: "studio-create" },
];

// The studio's progress bar (template: progress-bars "simple"): a bar per step, filled up to the current
// step, with a check on finished steps. Steps already reached are links to their section of the page;
// later steps are plain text until the user gets there.
export function StudioSteps({ current, complete, onGo }: { current: number; complete: boolean; onGo: (step: StudioStep) => void }) {
  return <nav aria-label="Creation progress" className="mt-6">
    <p className="text-sm font-medium text-ink">Step {current} of {studioSteps.length}<span className="text-muted"> · {studioSteps[current - 1].label}</span></p>
    <ol className="mt-3 grid grid-cols-4 gap-2 sm:gap-4">
      {studioSteps.map((step, i) => {
        const n = i + 1;
        const done = n < current || (complete && n <= current);
        const here = n === current;
        const reached = n <= current;
        const state = done ? "completed" : here ? "current step" : "not started";
        const content = <>
          <span aria-hidden="true" className={cx("block h-1 w-full rounded-full", reached ? "bg-primary" : "bg-line")} />
          <span className="mt-2 flex items-center gap-1.5 text-sm font-medium sm:text-base">
            <span aria-hidden="true" className={cx("flex size-5 shrink-0 items-center justify-center rounded-full text-xs tabular-nums",
              done ? "bg-primary text-on-primary" : here ? "ring-2 ring-primary text-primary" : "ring-1 ring-line text-muted")}>
              {done ? <CheckIcon className="size-3.5" /> : n}
            </span>
            <span className={cx("truncate", reached && "underline-offset-4 group-hover:underline")}>{step.label}<span className="sr-only">, {state}</span></span>
          </span>
        </>;
        return <li key={step.target}>
          {reached
            ? <a href={`#${step.target}`} aria-current={here ? "step" : undefined} aria-label={`${step.label}, ${state}`}
                onClick={event => { event.preventDefault(); onGo(step); }}
                className={cx("group block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent",
                  here ? "text-primary" : "text-ink hover:text-primary")}>
                {content}
              </a>
            : <span className="block cursor-default text-muted">{content}</span>}
        </li>;
      })}
    </ol>
  </nav>;
}
