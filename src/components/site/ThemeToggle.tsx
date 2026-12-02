"use client";

// Light / dark / system switch for the footer. "System" removes the override so the
// light-dark() tokens follow prefers-color-scheme; the choice is kept in localStorage.
import { useSyncExternalStore } from "react";
import { ComputerDesktopIcon, MoonIcon, SunIcon } from "@heroicons/react/20/solid";
import { cx } from "@/components/ui";

export type Theme = "light" | "dark" | "system";
const storageKey = "theme";
const changeEvent = "themechange";
const options = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: ComputerDesktopIcon },
] as const;

// Runs in <head> before the page paints, so a saved choice never flashes the other theme.
export const themeScript = `try{var t=localStorage.getItem("${storageKey}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(changeEvent, onChange);
  return () => { window.removeEventListener("storage", onChange); window.removeEventListener(changeEvent, onChange); };
}

function applyTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, theme);
  } catch { /* Private browsing can refuse storage; the choice still applies to this page. */ }
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new Event(changeEvent));
}

export function ThemeToggle() {
  // The server cannot know the saved choice, so it renders "system" and the client corrects it.
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system" as Theme);
  return <div role="radiogroup" aria-label="Colour theme" className="inline-flex gap-0.5 rounded-full bg-well p-0.5 ring-1 ring-line">
    {options.map(({ value, label, icon: Icon }) => {
      const selected = theme === value;
      return <button key={value} type="button" role="radio" aria-checked={selected} title={label}
        onClick={() => applyTheme(value)}
        className={cx("flex size-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-accent",
          selected ? "bg-surface text-ink shadow-xs ring-1 ring-line" : "text-muted hover:text-ink")}>
        <Icon aria-hidden="true" className="size-4" />
        <span className="sr-only">{label}</span>
      </button>;
    })}
  </div>;
}
