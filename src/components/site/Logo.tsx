// Compass-rose mark used in the header and footer.
export function LogoMark({ className = "size-8" }: { className?: string }) {
  return <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
    <circle cx="16" cy="16" r="14.5" className="fill-surface stroke-primary" strokeWidth="1.5" />
    <path d="M16 3.5 19.5 16 16 28.5 12.5 16Z" className="fill-primary" />
    <path d="M3.5 16 16 12.5 28.5 16 16 19.5Z" className="fill-accent" opacity=".85" />
    <circle cx="16" cy="16" r="2" className="fill-surface" />
  </svg>;
}

export function Logo() {
  return <span className="flex items-center gap-2.5">
    <LogoMark />
    <span className="font-serif text-lg font-semibold tracking-tight text-ink">Worldbuilder Maps</span>
  </span>;
}
