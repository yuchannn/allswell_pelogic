"use client";

import { useEffect, useRef } from "react";
import { PhotoFrame } from "@/components/snapshot/PhotoFrame";
import { ageColor } from "@/lib/age";
import { formatAgeShort, formatDateUTC, formatLat, formatLon, formatTimeUTC } from "@/lib/format";
import { normalizeCallsign } from "@/lib/photos/identity";
import type { PhotoRecord } from "@/lib/photos/types";
import { clockAhead, isNewArrival } from "@/lib/photos/view";
import { useLocale } from "./LocaleContext";

interface Props {
  /** Newest capture first */
  photos: PhotoRecord[];
  /** Photos held by the ground station — may exceed what is listed */
  totalPhotos: number;
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/**
 * Sightings: one row per photo the ground station has actually received, newest
 * capture first. A row says which drone, when and where — and nothing about what
 * is in the picture, because nothing has analysed it.
 */
export function SightingsList({ photos, totalPhotos, now, selectedId, onSelect }: Props) {
  const { t, locale } = useLocale();
  const listRef = useRef<HTMLUListElement | null>(null);

  // keep the selected row in view when the selection comes from a frame or the keyboard
  useEffect(() => {
    if (!selectedId || !listRef.current) return;
    listRef.current.querySelector<HTMLElement>(`[data-id="${selectedId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={t("sightings")}>
      <div className="flex items-baseline justify-between gap-2 border-b border-line px-3 py-2">
        <h2 className="panel-title">
          {t("sightings")} <span className="readout ml-1 text-text">{totalPhotos}</span>
          <span className="ml-1.5 tracking-normal text-dim normal-case">{t("sightingsSub")}</span>
        </h2>
        {totalPhotos > photos.length && (
          <span className="readout shrink-0 text-2xs text-dim">
            {t("newestShown")} {photos.length}
          </span>
        )}
      </div>

      {photos.length === 0 ? (
        <div className="p-4 text-sm leading-relaxed text-muted">{t("noSightings")}</div>
      ) : (
        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {photos.map((photo, index) => {
            const selected = photo.id === selectedId;
            const ageMs = now - photo.capturedAt;
            const callsign = normalizeCallsign(photo.droneId);
            const skewed = clockAhead(photo);
            return (
              <li key={photo.id} data-id={photo.id}>
                <button
                  type="button"
                  onClick={() => onSelect(photo.id)}
                  aria-pressed={selected}
                  className={`grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2.5 border-b border-line/70 px-3 py-1.5 text-left transition-colors ${
                    selected ? "bg-panel-3" : "hover:bg-panel-2"
                  }`}
                >
                  {/* the rows on screen at once load straight away; the long tail waits until scrolled to */}
                  <PhotoFrame photo={photo} callsign={callsign} sizes="8vw" hud="none" eager={index < 12} className="h-[4.125rem] w-full" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <svg viewBox="-7 -8 14 16" aria-hidden="true" className="h-3 w-3 shrink-0">
                        <path d="M0 -8 L7 7 L0 3.5 L-7 7 Z" fill="var(--color-drone)" />
                      </svg>
                      <span className="readout max-w-[60%] shrink-0 truncate text-sm font-semibold text-text">{callsign}</span>
                      {/* between callsign and age: the system id, then the NEW tag — each whole or not at all */}
                      <span className="fits h-5 items-center leading-5">
                        <span className="readout text-2xs text-dim">SYS {photo.systemId}</span>
                        {isNewArrival(photo, now) && <span className="tag ml-1.5 border border-accent/50 bg-accent/15 text-accent">{t("newTag")}</span>}
                      </span>
                      {/* an age measured against a disagreeing clock is not shown as fact */}
                      {!skewed && (
                        <span className="readout shrink-0 pl-1 text-sm" style={{ color: ageColor(ageMs) }}>
                          {formatAgeShort(ageMs, locale)}
                        </span>
                      )}
                    </span>
                    <span className="readout mt-0.5 flex items-baseline gap-1.5 text-xs text-text">
                      <span>{formatTimeUTC(photo.capturedAt)}</span>
                      <span className="fits h-4 items-baseline text-dim">
                        <span>{formatDateUTC(photo.capturedAt)}</span>
                      </span>
                      {skewed && (
                        <span className="shrink-0 text-2xs text-warn" title={t("clockSkew")}>
                          {t("clockSkewTag")}
                        </span>
                      )}
                    </span>
                    <span className="readout mt-0.5 block truncate text-xs text-muted">
                      {photo.position ? (
                        `${formatLat(photo.position.lat)} ${formatLon(photo.position.lon)}`
                      ) : (
                        <span className="text-warn">{t("noPosition")}</span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
