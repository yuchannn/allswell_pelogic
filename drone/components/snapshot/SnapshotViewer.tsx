"use client";

import { useEffect, useRef } from "react";
import { useLocale } from "@/components/console/LocaleContext";
import { ageBucket, ageColor } from "@/lib/age";
import { formatAgeLong, formatBearing, formatDateUTC, formatDuration, formatLat, formatLon, formatTimeUTC } from "@/lib/format";
import { normalizeCallsign } from "@/lib/photos/identity";
import type { PhotoRecord } from "@/lib/photos/types";
import { clockAhead, isNewArrival } from "@/lib/photos/view";
import { PhotoFrame, photoUrl } from "./PhotoFrame";

interface Props {
  photo: PhotoRecord;
  now: number;
  /** Where this photo sits in the sightings list, 1-based */
  position: number;
  count: number;
  fullscreen: { active: boolean; supported: boolean; toggle: () => void };
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}

/**
 * Full-screen review of one photo. The picture is fitted to the stage at its own
 * aspect ratio and the facts that came with it — drone, capture time, position —
 * stay on screen underneath.
 */
export function SnapshotViewer({ photo, now, position, count, fullscreen, onClose, onPrev, onNext }: Props) {
  const { t, locale } = useLocale();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const callsign = normalizeCallsign(photo.droneId);
  const ageMs = now - photo.capturedAt;
  const skewed = clockAhead(photo);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${t("photo")} ${callsign} ${formatTimeUTC(photo.capturedAt)}`}
      tabIndex={-1}
      className="fade-in fixed inset-0 z-50 flex flex-col bg-bg/95 outline-none backdrop-blur-sm"
      onClick={onClose}
    >
      {/* top bar */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-panel/80 px-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-drone" />
          <h2 className="panel-title">{t("photo")}</h2>
          <span className="readout text-base font-bold text-text">{callsign}</span>
          <span className="readout text-xs text-muted">SYS {photo.systemId}</span>
          {isNewArrival(photo, now) && <span className="tag blink border border-accent/50 bg-accent/15 text-accent">{t("newTag")}</span>}
          <span className="readout text-xs text-dim">
            {position} / {count}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden text-xs text-dim md:inline">{t("viewerHint")}</span>
          <a className="btn" href={photoUrl(photo.id)} target="_blank" rel="noreferrer">
            {t("openOriginal")}
          </a>
          {fullscreen.supported && (
            <button type="button" className="btn" onClick={fullscreen.toggle} aria-pressed={fullscreen.active}>
              ⛶ {fullscreen.active ? t("exitFullscreen") : t("fullscreen")}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose} aria-label={t("close")}>
            ✕ {t("close")} <span className="readout text-2xs text-dim">Esc</span>
          </button>
        </div>
      </div>

      {/* stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-16 py-4">
        <NavBtn side="left" label={t("prev")} onClick={onPrev}>
          ◀
        </NavBtn>
        {/* clicking the backdrop closes the viewer; clicking the picture itself does not */}
        <PhotoFrame
          photo={photo}
          callsign={callsign}
          sizes="100vw"
          eager
          className="h-full w-full [&>.frame]:shadow-[0_20px_80px_rgba(0,0,0,0.7)]"
          onPictureClick={(e) => e.stopPropagation()}
        />
        <NavBtn side="right" label={t("next")} onClick={onNext}>
          ▶
        </NavBtn>
      </div>

      {/* bottom strip: what came with the photo */}
      <div
        className="flex h-[4.75rem] shrink-0 items-center gap-8 overflow-hidden border-t border-line bg-panel/80 px-5"
        onClick={(e) => e.stopPropagation()}
      >
        <Stat label={t("captured")} value={formatTimeUTC(photo.capturedAt)} sub={formatDateUTC(photo.capturedAt)} big />
        <Stat
          label={t("photoAge")}
          value={skewed ? <span className="text-warn">{t("clockSkewTag")}</span> : <span style={{ color: ageColor(ageMs) }}>{formatAgeLong(ageMs, locale)}</span>}
          sub={skewed ? t("clockSkew") : t(`ageBucket_${ageBucket(ageMs)}`)}
          warn={skewed}
          big
        />
        <Stat
          label={t("position")}
          value={photo.position ? `${formatLat(photo.position.lat)}  ${formatLon(photo.position.lon)}` : <span className="text-warn">{t("positionUnknown")}</span>}
          big
        />
        <Stat
          label={`${t("altitude")} · ${t("heading")}`}
          value={`${photo.altM !== null ? `${Math.round(photo.altM)} m` : "—"} · ${photo.headingDeg !== null ? formatBearing(photo.headingDeg) : "—"}`}
        />
        <Stat label={t("receivedAt")} value={formatTimeUTC(photo.receivedAt)} sub={skewed ? undefined : `${t("downlink")} ${formatDuration(photo.receivedAt - photo.capturedAt)}`} />
        <Stat label={t("classifier")} value={<span className="text-muted">—</span>} sub={t("classifierNone")} />
      </div>
    </div>
  );
}

function NavBtn({ side, label, onClick, children }: { side: "left" | "right"; label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={`absolute top-1/2 z-10 flex h-12 w-10 -translate-y-1/2 items-center justify-center rounded-md border border-line bg-panel/80 text-base text-muted transition-colors hover:bg-panel-3 hover:text-text ${
        side === "left" ? "left-3" : "right-3"
      }`}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
    >
      {children}
    </button>
  );
}

function Stat({ label, value, sub, big = false, warn = false }: { label: string; value: React.ReactNode; sub?: string; big?: boolean; warn?: boolean }) {
  return (
    <div className="min-w-0 shrink-0">
      <div className="text-2xs tracking-wider text-dim uppercase">{label}</div>
      <div className={`readout leading-tight whitespace-pre text-text ${big ? "text-xl font-semibold" : "text-base font-semibold"}`}>{value}</div>
      {sub && <div className={`mt-0.5 max-w-[18rem] text-2xs ${warn ? "leading-tight whitespace-normal text-warn" : "truncate text-muted"}`}>{sub}</div>}
    </div>
  );
}
