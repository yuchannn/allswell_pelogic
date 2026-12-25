"use client";

import type { CSSProperties } from "react";
import { useLocale } from "@/components/console/LocaleContext";
import { PhotoFrame } from "@/components/snapshot/PhotoFrame";
import { useSettledLatest } from "@/hooks/useSettledLatest";
import { AGE, ageColor } from "@/lib/age";
import { formatAgeLong, formatAgeShort, formatBearing, formatDateUTC, formatLat, formatLon, formatTimeUTC } from "@/lib/format";
import type { DroneSummary, PhotoRecord } from "@/lib/photos/types";
import { clockAhead, isNewArrival } from "@/lib/photos/view";
import { Filmstrip } from "./Filmstrip";

interface TileProps {
  drone: DroneSummary;
  /** 1-based hot-key shown next to the callsign */
  index: number;
  /** This drone's photos held by the wall, newest first */
  photos: PhotoRecord[];
  now: number;
  selectedId: string | null;
  focused: boolean;
  /** The one large frame of the focus layout */
  large: boolean;
  /** Give the room below the main frame to this drone's earlier photos */
  earlier: boolean;
  /** `<img sizes>` of the main frame */
  sizes: string;
  /** A roster is configured and this aircraft is not on it */
  flagUnlisted: boolean;
  className?: string;
  onSelect: (id: string) => void;
  onFocus: () => void;
  onExpand: (id: string) => void;
}

/** What a tile's border and marker say about how recently its drone delivered. */
function arrivalState(drone: DroneSummary, now: number) {
  const sinceReceived = drone.lastReceivedAt !== null ? now - drone.lastReceivedAt : null;
  return {
    // pulse the border for the first moments after a photo lands, so an arrival is visible from across the room
    arriving: sinceReceived !== null && sinceReceived < AGE.arrivalFlashMs,
    reporting: sinceReceived !== null && sinceReceived < AGE.freshMs,
  };
}

function DroneMark({ reporting, className }: { reporting: boolean; className: string }) {
  return (
    <svg viewBox="-7 -8 14 16" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d="M0 -8 L7 7 L0 3.5 L-7 7 Z" fill={reporting ? "var(--color-drone)" : "var(--color-dim)"} />
    </svg>
  );
}

/**
 * One aircraft = one tile: who it is, its newest photo with capture time and
 * position, and its earlier photos underneath. Everything shown comes from the
 * uploads themselves; a tile with no upload yet says so.
 */
export function DroneTile({ drone, index, photos, now, selectedId, focused, large, earlier, sizes, flagUnlisted, className = "", onSelect, onFocus, onExpand }: TileProps) {
  const { t, locale } = useLocale();
  const { arriving, reporting } = arrivalState(drone, now);
  // The photo this tile presents: the drone's newest once its picture has loaded, the previous one until then.
  const { shown: latest, pending, settle } = useSettledLatest(drone.latest);

  const ageMs = latest ? now - latest.capturedAt : 0;
  const isNew = latest !== null && isNewArrival(latest, now);
  const shownSelected = latest !== null && latest.id === selectedId;
  const identityClash = drone.otherSystemIds.length > 0 || drone.otherCallsigns.length > 0;
  const warnings = [
    flagUnlisted ? t("unlisted") : "",
    drone.otherSystemIds.length ? `${t("alsoSystemIds")} ${drone.otherSystemIds.join(", ")}` : "",
    drone.otherCallsigns.length ? `${t("alsoCallsigns")} ${drone.otherCallsigns.join(", ")}` : "",
  ].filter(Boolean);

  const borderClass = arriving ? "arrival-ring" : focused ? "border-accent-2/70" : shownSelected ? "border-line-2" : "border-line";

  // everything older than the photo in the main frame (a newer one still loading is not "earlier")
  const earlierPhotos = earlier && latest ? photos.filter((p) => p.id !== latest.id && p.id !== pending?.id) : [];
  // With earlier photos to show, and a tile tall enough for both (see .tile in globals.css), the frame
  // takes the photo's own shape and leaves the rest of the tile to them.
  const shapedStage = latest !== null && earlierPhotos.length > 0;
  const ratio = Math.min(2.4, Math.max(0.5, latest?.width && latest.height ? latest.width / latest.height : 4 / 3));

  return (
    <article
      className={`tile flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-panel-2 ${borderClass} ${className}`}
      aria-label={`${drone.callsign} ${t("feeds")}`}
    >
      {/* in a narrow tile (many drones, or very large text) the secondary items give way to callsign and system id */}
      <header className="@container flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line px-2.5 whitespace-nowrap">
        <div className="flex min-w-0 items-center gap-2">
          <DroneMark reporting={reporting} className="h-4 w-4" />
          {/* the callsign is the last thing to give way; only a very long one is cut */}
          <span className="readout max-w-[70%] shrink-0 truncate text-lg font-semibold text-text">{drone.callsign}</span>
          <span className="readout hidden text-2xs text-dim @[15rem]:inline">{index}</span>
          <span className="tag shrink-0 border border-line-2 bg-panel-3 text-muted">SYS {drone.systemId}</span>
          {warnings.length > 0 && (
            <>
              <span className="hidden min-w-0 items-center gap-2 @[22rem]:flex">
                {flagUnlisted && <span className="tag border border-warn/50 bg-warn/10 text-warn">{t("unlisted")}</span>}
                {identityClash && (
                  <span className="tag border border-warn/50 bg-warn/10 text-warn" title={warnings.join(" · ")}>
                    ⚠ ID
                  </span>
                )}
              </span>
              <span className="tag shrink-0 border border-warn/50 bg-warn/10 text-warn @[22rem]:hidden" title={warnings.join(" · ")}>
                ⚠
              </span>
            </>
          )}
        </div>

        <div className="readout flex shrink-0 items-center gap-3 text-xs text-muted">
          <span className="hidden @[19rem]:inline">
            {t("photos")} <span className="text-text">{drone.photoCount}</span>
          </span>
          <div className="flex items-center gap-1">
            {!large && (
              <span className="hidden @[15rem]:block">
                <IconBtn label={t("focusDrone")} onClick={onFocus}>
                  ⤢
                </IconBtn>
              </span>
            )}
            {latest && (
              <span className="hidden @[16rem]:block">
                <IconBtn label={t("viewFullscreen")} onClick={() => onExpand(latest.id)}>
                  ⛶
                </IconBtn>
              </span>
            )}
          </div>
        </div>
      </header>

      {/* shaped (tall tiles only): as tall as the photo needs, but it yields before the earlier photos lose their one full row */}
      <div className={`tile-stage relative min-h-0 bg-black p-2 ${shapedStage ? "tile-stage-shaped" : ""}`} style={shapedStage ? ({ "--tile-ar": ratio } as CSSProperties) : undefined}>
        {latest ? (
          <div
            role="button"
            tabIndex={0}
            aria-label={`${drone.callsign} · ${t("latestPhoto")} ${formatTimeUTC(latest.capturedAt)}`}
            aria-pressed={shownSelected}
            onClick={() => onSelect(latest.id)}
            onDoubleClick={() => onExpand(latest.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(latest.id);
              }
            }}
            className="h-full w-full cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <PhotoFrame photo={latest} callsign={drone.callsign} sizes={sizes} eager selected={shownSelected} className="h-full w-full" next={pending} onSettled={settle} />
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line-2 text-center">
            <span className="text-base font-semibold tracking-wider text-muted">{t("noPhotoFrame")}</span>
            <span className="readout text-xs text-dim">
              {drone.callsign} · SYS {drone.systemId}
            </span>
          </div>
        )}
      </div>

      {/* caption: the numbers to read from across the room */}
      <footer className="@container shrink-0 border-t border-line px-2.5 py-1.5">
        {latest ? (
          <>
            {/*
              Capture time and age always fit. The widths at which the NEW tag and the spelled-out age join
              them allow for the longest age there is ("47 h 59 min ago"), so the row cannot overflow.
            */}
            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
              <div className="flex min-w-0 flex-1 items-baseline gap-2">
                {isNew && <span className="tag blink hidden shrink-0 self-center bg-accent text-bg @[15rem]:inline-flex">{t("newTag")}</span>}
                <span className="readout text-xl font-semibold text-text">{formatTimeUTC(latest.capturedAt)}</span>
                {/* the date takes whatever room is left, whole or not at all */}
                <span className="fits readout h-4 items-baseline text-xs text-dim">
                  <span>{formatDateUTC(latest.capturedAt)}</span>
                </span>
              </div>
              {clockAhead(latest) ? (
                // the phone's clock is ahead of the station's: an age computed from it would be fiction
                <span className="tag shrink-0 self-center border border-warn/50 bg-warn/10 text-warn" title={t("clockSkew")}>
                  {t("clockSkewTag")}
                </span>
              ) : (
                <span className="readout shrink-0 text-base font-semibold" style={{ color: ageColor(ageMs) }}>
                  <span className="hidden @[19.5rem]:inline">{formatAgeLong(ageMs, locale)}</span>
                  <span className="@[19.5rem]:hidden">{formatAgeShort(ageMs, locale)}</span>
                </span>
              )}
            </div>
            <div className="readout mt-0.5 flex items-baseline justify-between gap-3 text-sm">
              {latest.position ? (
                // latitude and longitude stay whole; in a narrow tile the longitude moves to a second line
                <span className="flex flex-wrap gap-x-[1ch] text-text">
                  <span className="whitespace-nowrap">{formatLat(latest.position.lat)}</span>
                  <span className="whitespace-nowrap">{formatLon(latest.position.lon)}</span>
                </span>
              ) : (
                <span className="text-warn">{t("noPosition")}</span>
              )}
              {/* altitude and heading join the position only where the tile is wide enough */}
              <span className="hidden shrink-0 text-xs whitespace-nowrap text-muted @md:inline">
                {latest.altM !== null && `${t("altitude")} ${Math.round(latest.altM)} m`}
                {latest.altM !== null && latest.headingDeg !== null && " · "}
                {latest.headingDeg !== null && `${t("heading")} ${formatBearing(latest.headingDeg)}`}
              </span>
            </div>
          </>
        ) : (
          <span className="text-sm text-muted">{t("noPhotosYet")}</span>
        )}
      </footer>

      {earlierPhotos.length > 0 && <Filmstrip photos={earlierPhotos} callsign={drone.callsign} now={now} selectedId={selectedId} onSelect={onSelect} />}
    </article>
  );
}

interface ChipProps {
  drone: DroneSummary;
  index: number;
  now: number;
  onFocus: () => void;
}

/**
 * A drone that is not in the large frame of the focus layout: its newest photo
 * as a thumbnail with the same labels, one click from becoming the large one.
 */
export function DroneChip({ drone, index, now, onFocus }: ChipProps) {
  const { t, locale } = useLocale();
  const { arriving, reporting } = arrivalState(drone, now);
  const { shown: latest, pending, settle } = useSettledLatest(drone.latest);
  const ageMs = latest ? now - latest.capturedAt : 0;

  return (
    <button
      type="button"
      onClick={onFocus}
      title={`${t("focusDrone")} · ${index}`}
      aria-label={`${drone.callsign} · ${t("focusDrone")}`}
      className={`@container flex min-h-0 min-w-0 items-stretch gap-2.5 overflow-hidden rounded-md border bg-panel-2 p-1.5 text-left whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
        arriving ? "arrival-ring" : "border-line hover:border-line-2"
      }`}
    >
      {/* with many drones the chips get narrow: the thumbnail goes first, then the lesser labels */}
      <span className="hidden aspect-[4/3] h-full shrink-0 overflow-hidden rounded bg-black @[15rem]:block">
        {latest ? (
          <PhotoFrame photo={latest} callsign={drone.callsign} sizes="12vw" hud="none" eager className="h-full w-full" next={pending} onSettled={settle} />
        ) : (
          <span className="flex h-full w-full items-center justify-center rounded border border-dashed border-line-2 px-1 text-center text-2xs whitespace-normal text-muted">
            {t("noPhotoFrame")}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
        <span className="flex items-center gap-1.5">
          <DroneMark reporting={reporting} className="h-3.5 w-3.5" />
          <span className="readout max-w-[60%] shrink-0 truncate text-base font-semibold text-text">{drone.callsign}</span>
          <span className="readout hidden text-2xs text-dim @[15rem]:inline">{index}</span>
          {/* two chips may share a callsign; the system id is what tells them apart, so it outlasts the NEW tag */}
          <span className="tag shrink-0 border border-line-2 bg-panel-3 text-muted">SYS {drone.systemId}</span>
          {latest && isNewArrival(latest, now) && <span className="tag blink hidden bg-accent text-bg @[12rem]:inline-flex">{t("newTag")}</span>}
        </span>
        {latest ? (
          <>
            <span className="readout flex items-baseline gap-2 text-sm text-text">
              {formatTimeUTC(latest.capturedAt)}
              {clockAhead(latest) ? (
                <span className="text-2xs text-warn" title={t("clockSkew")}>
                  {t("clockSkewTag")}
                </span>
              ) : (
                <span className="font-semibold" style={{ color: ageColor(ageMs) }}>
                  {formatAgeShort(ageMs, locale)}
                </span>
              )}
            </span>
            <span className="readout truncate text-xs text-muted">
              {latest.position ? `${formatLat(latest.position.lat)} ${formatLon(latest.position.lon)}` : <span className="text-warn">{t("noPosition")}</span>}
            </span>
          </>
        ) : (
          <span className="text-xs text-muted">{t("noPhotosYet")}</span>
        )}
      </span>
    </button>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="flex h-6 w-6 items-center justify-center rounded border border-line text-xs text-muted transition-colors hover:bg-panel-3 hover:text-text"
    >
      {children}
    </button>
  );
}
