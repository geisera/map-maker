// Shared form and feedback components, adapted from the Tailwind UI snippets in /templates
// (buttons, input with label and help text, native select, checkbox with description, alerts, badges)
// and recoloured to the brand tokens defined in globals.css.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { CheckCircleIcon, ChevronDownIcon, ExclamationTriangleIcon, InformationCircleIcon, XCircleIcon } from "@heroicons/react/20/solid";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

// ---- Buttons (templates: 01-primary-buttons, 02-secondary-buttons, 05-soft-buttons, 06-buttons-with-leading-icon) ----
type Variant = "primary" | "secondary" | "soft";
type Size = "sm" | "md" | "lg";
const variants: Record<Variant, string> = {
  primary: "bg-primary text-on-primary shadow-xs hover:bg-primary-strong",
  secondary: "bg-surface text-ink shadow-xs ring-1 ring-line ring-inset hover:bg-well",
  soft: "bg-primary/10 text-primary hover:bg-primary/20",
};
const sizes: Record<Size, string> = {
  sm: "gap-x-1.5 px-2.5 py-1.5 text-sm",
  md: "gap-x-2 px-3 py-2 text-sm",
  lg: "gap-x-2 px-3.5 py-2.5 text-base",
};
export function buttonClass(variant: Variant = "secondary", size: Size = "md", extra?: string) {
  return cx("inline-flex items-center justify-center rounded-md font-semibold transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    "disabled:cursor-not-allowed disabled:opacity-50", variants[variant], sizes[size], extra);
}
export function Button({ variant, size, className, type = "button", ...props }: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}
export function ButtonLink({ variant, size, className, ...props }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

// ---- Form fields (templates: 01-input-with-label, 02-input-with-label-and-help-text, 01-simple-native) ----
export const controlClass = cx("block w-full rounded-md bg-field px-3 py-1.5 text-base text-ink outline-1 -outline-offset-1 outline-line",
  "placeholder:text-muted/70 focus:outline-2 focus:-outline-offset-2 focus:outline-primary sm:text-sm/6",
  "disabled:cursor-not-allowed disabled:opacity-60");

export function Field({ id, label, hint, children, className }: { id: string; label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <div className={className}>
    <label htmlFor={id} className="block text-sm/6 font-medium text-ink">{label}</label>
    <div className="mt-2">{children}</div>
    {hint && <p id={`${id}-hint`} className="mt-2 text-sm text-muted">{hint}</p>}
  </div>;
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cx(controlClass, props.className)} />;
}

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={cx(controlClass, "resize-y", props.className)} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return <div className="grid grid-cols-1">
    <select {...props} className={cx(controlClass, "col-start-1 row-start-1 appearance-none pr-8 *:bg-surface", className)}>{children}</select>
    <ChevronDownIcon aria-hidden="true" className="pointer-events-none col-start-1 row-start-1 mr-2 size-5 self-center justify-self-end text-muted sm:size-4" />
  </div>;
}

// ---- Checkbox with description (template: 01-list-with-description) ----
export function Checkbox({ id, label, description, className, ...props }: Omit<ComponentProps<"input">, "type"> & {
  id: string; label: ReactNode; description?: ReactNode;
}) {
  return <div className={cx("flex gap-3", className)}>
    <div className="flex h-6 shrink-0 items-center">
      <div className="group grid size-4 grid-cols-1">
        <input id={id} type="checkbox" aria-describedby={description ? `${id}-description` : undefined} {...props}
          className="col-start-1 row-start-1 appearance-none rounded-sm border border-line bg-field checked:border-primary checked:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:border-line disabled:bg-well disabled:checked:bg-well forced-colors:appearance-auto" />
        <svg fill="none" viewBox="0 0 14 14" className="pointer-events-none col-start-1 row-start-1 size-3.5 self-center justify-self-center stroke-on-primary group-has-disabled:stroke-muted">
          <path d="M3 8L6 11L11 3.5" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="opacity-0 group-has-checked:opacity-100" />
        </svg>
      </div>
    </div>
    <div className="text-sm/6">
      <label htmlFor={id} className="font-medium text-ink">{label}</label>
      {description && <p id={`${id}-description`} className="text-muted">{description}</p>}
    </div>
  </div>;
}

// ---- Alerts (templates: 05-with-accent-border, 01-with-description) ----
const tones = {
  info: { box: "border-primary bg-primary/10", text: "text-ink", icon: InformationCircleIcon, iconClass: "text-primary" },
  success: { box: "border-success bg-success-soft", text: "text-success", icon: CheckCircleIcon, iconClass: "text-success" },
  warning: { box: "border-accent bg-warn-soft", text: "text-warn", icon: ExclamationTriangleIcon, iconClass: "text-accent" },
  error: { box: "border-danger bg-danger-soft", text: "text-danger", icon: XCircleIcon, iconClass: "text-danger" },
} as const;
export function Alert({ tone = "info", title, children, role, className }: {
  tone?: keyof typeof tones; title?: ReactNode; children: ReactNode; role?: "alert" | "status"; className?: string;
}) {
  const { box, text, icon: Icon, iconClass } = tones[tone];
  return <div role={role} className={cx("rounded-r-md border-l-4 p-4", box, className)}>
    <div className="flex">
      <Icon aria-hidden="true" className={cx("size-5 shrink-0", iconClass)} />
      <div className={cx("ml-3 text-sm", text)}>
        {title && <h3 className="font-medium">{title}</h3>}
        <div className={title ? "mt-1" : undefined}>{children}</div>
      </div>
    </div>
  </div>;
}

// ---- Badge (template: 01-with-border badge style) ----
const badgeTones = {
  warn: "bg-warn-soft text-warn ring-accent/30",
  neutral: "bg-well text-muted ring-line",
  success: "bg-success-soft text-success ring-success/30",
  error: "bg-danger-soft text-danger ring-danger/30",
} as const;
export function Badge({ children, tone = "warn" }: { children: ReactNode; tone?: keyof typeof badgeTones }) {
  return <span className={cx("inline-flex items-center rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset", badgeTones[tone])}>{children}</span>;
}

// ---- Panel / card (template: 05-simple-card) ----
export function Panel({ title, description, action, children, className, as: Tag = "section", ...rest }: {
  title?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
  as?: "section" | "div"; "aria-label"?: string; "aria-labelledby"?: string;
}) {
  return <Tag className={cx("overflow-hidden rounded-lg bg-surface shadow-xs ring-1 ring-line", className)} {...rest}>
    {(title || action) && <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-5">
      <div>
        {title && <h2 className="text-base/7 font-semibold text-ink">{title}</h2>}
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>}
    <div className="px-4 py-5 sm:px-5">{children}</div>
  </Tag>;
}

// ---- Segmented control (template: 06-with-tabs, "pills" variant) ----
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string; hidden?: boolean }[]; value: T; onChange: (value: T) => void;
}) {
  return <nav aria-label={label} className="flex flex-wrap gap-1 rounded-lg bg-surface p-1 ring-1 ring-line">
    {options.filter(option => !option.hidden).map(option => <button key={option.value} type="button"
      aria-pressed={value === option.value} onClick={() => onChange(option.value)}
      className={cx("rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
        value === option.value ? "bg-primary text-on-primary shadow-xs" : "text-muted hover:bg-well hover:text-ink")}>
      {option.label}
    </button>)}
  </nav>;
}

// ---- Radio cards (template: 10-cards) ----
// A native radio group drawn as cards: arrow keys, focus and the checked state come from the inputs.
export function RadioCards<T extends string>({ name, legend, options, value, onChange, columns = "sm:grid-cols-3", className }: {
  name: string; legend: ReactNode; value: T; onChange: (value: T) => void; columns?: string; className?: string;
  options: { value: T; title: ReactNode; description?: ReactNode; detail?: ReactNode; label: string; disabled?: boolean }[];
}) {
  return <fieldset className={className}>
    <legend className="text-sm/6 font-medium text-ink">{legend}</legend>
    <div className={cx("mt-2 grid grid-cols-1 gap-3", columns)}>
      {options.map(option => <label key={option.value} aria-label={option.label}
        className="group relative flex rounded-lg bg-surface p-4 ring-1 ring-line has-checked:ring-2 has-checked:ring-primary has-checked:bg-primary/5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-disabled:opacity-50">
        <input type="radio" name={name} value={option.value} checked={value === option.value} disabled={option.disabled}
          onChange={() => onChange(option.value)} className="absolute inset-0 cursor-pointer appearance-none focus:outline-none disabled:cursor-not-allowed" />
        <span className="flex-1">
          <span className="block text-sm font-medium text-ink">{option.title}</span>
          {option.description && <span className="mt-1 block text-sm text-muted">{option.description}</span>}
          {option.detail && <span className="mt-3 block text-sm font-medium text-ink tabular-nums">{option.detail}</span>}
        </span>
        <CheckCircleIcon aria-hidden="true" className="invisible size-5 shrink-0 text-primary group-has-checked:visible" />
      </label>)}
    </div>
  </fieldset>;
}

// ---- Small option cards (template: 11-small-cards) ----
export function OptionCards<T extends string>({ name, legend, options, value, onChange }: {
  name: string; legend: ReactNode; value: T; onChange: (value: T) => void;
  options: { value: T; title: ReactNode; detail?: ReactNode; label: string; disabled?: boolean }[];
}) {
  return <fieldset>
    <legend className="text-sm/6 font-medium text-ink">{legend}</legend>
    <div className="mt-2 grid grid-cols-3 gap-3">
      {options.map(option => <label key={option.value} aria-label={option.label}
        className="group relative flex flex-col items-center justify-center rounded-md bg-surface p-3 text-center ring-1 ring-line has-checked:bg-primary has-checked:ring-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-disabled:opacity-40">
        <input type="radio" name={name} value={option.value} checked={value === option.value} disabled={option.disabled}
          onChange={() => onChange(option.value)} className="absolute inset-0 cursor-pointer appearance-none focus:outline-none disabled:cursor-not-allowed" />
        <span className="text-sm font-medium text-ink group-has-checked:text-on-primary">{option.title}</span>
        {option.detail && <span className="mt-0.5 text-xs text-muted tabular-nums group-has-checked:text-on-primary/90">{option.detail}</span>}
      </label>)}
    </div>
  </fieldset>;
}

// ---- Quantity stepper (template: 09-input-with-add-on, shared borders) ----
export function Stepper({ id, label, value, min, max, onChange, hint }: {
  id: string; label: ReactNode; value: number; min: number; max: number; onChange: (value: number) => void; hint?: ReactNode;
}) {
  const step = "flex w-10 items-center justify-center bg-surface text-ink outline-1 -outline-offset-1 outline-line hover:bg-well focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
  return <div>
    <label htmlFor={id} className="block text-sm/6 font-medium text-ink">{label}</label>
    <div className="mt-2 flex w-36">
      <button type="button" aria-label="One fewer" disabled={value <= min} onClick={() => onChange(value - 1)} className={cx(step, "rounded-l-md text-lg")}>−</button>
      <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value}
        onChange={event => onChange(Math.min(max, Math.max(min, Number(event.target.value) || min)))}
        className="block w-full min-w-0 bg-field px-2 py-1.5 text-center text-base text-ink tabular-nums outline-1 -outline-offset-1 outline-line [appearance:textfield] focus:outline-2 focus:-outline-offset-2 focus:outline-primary sm:text-sm/6 [&::-webkit-inner-spin-button]:appearance-none" />
      <button type="button" aria-label="One more" disabled={value >= max} onClick={() => onChange(value + 1)} className={cx(step, "rounded-r-md text-lg")}>+</button>
    </div>
    {hint && <p className="mt-2 text-sm text-muted">{hint}</p>}
  </div>;
}
