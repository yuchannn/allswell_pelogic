/** Allswell delta-wing mark + joint wordmark with Win Far Fishery (穩發漁業). */
export function DeltaMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="alw-mark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7fe6ff" />
          <stop offset="1" stopColor="#1fa8d2" />
        </linearGradient>
      </defs>
      <path d="M12 2.5 L22 20.5 L12 16.2 L2 20.5 Z" fill="url(#alw-mark)" />
      <path d="M12 2.5 L12 16.2" stroke="#04070d" strokeWidth="1.1" strokeOpacity="0.6" />
    </svg>
  );
}

/**
 * Sized by the header it sits in (a container): where very large text leaves no room beside
 * the clock, "WIN FAR" and then "× 穩發" step aside rather than run into it.
 */
export function Logo() {
  return (
    <div className="flex shrink-0 items-center gap-3 select-none">
      <DeltaMark className="h-7 w-7 drop-shadow-[0_0_10px_rgba(63,211,255,0.45)]" />
      <div className="flex items-baseline gap-2.5 leading-none">
        <span className="text-[1.0625rem] font-bold tracking-[0.22em] text-text">ALLSWELL</span>
        <span className="hidden text-[0.8125rem] text-dim @[29rem]:inline">×</span>
        <span className="hidden items-baseline gap-1.5 @[29rem]:flex">
          <span className="text-[1.1875rem] font-bold tracking-[0.08em] text-text">穩發</span>
          <span className="hidden text-[0.625rem] font-semibold tracking-[0.2em] text-muted @[33rem]:inline">WIN FAR</span>
        </span>
      </div>
    </div>
  );
}
