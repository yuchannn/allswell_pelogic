"use client";

import { PhotoFrame } from "@/components/snapshot/PhotoFrame";
import { useLocale } from "@/components/console/LocaleContext";
import { ageColor } from "@/lib/age";
import { formatAgeCoarse, formatDateUTC, formatTimeUTC } from "@/lib/format";
import type { PhotoRecord } from "@/lib/photos/types";

interface Props {
  /** This drone's photos before the one in the main frame, newest first */
  photos: PhotoRecord[];
  callsign: string;
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  max?: number;
}

/**
 * A drone's earlier photos — its own contact sheet, newest first. It fills the
 * room the tile has left with whole rows: always at least one, and a row that
 * would not fit whole is left out rather than cut in half. In a tile too short
 * to keep the newest photo large above it, it is not shown at all (`.tile-earlier`).
 */
export function Filmstrip({ photos, callsign, now, selectedId, onSelect, max = 18 }: Props) {
  const { t, locale } = useLocale();
  return (
    <div className="tile-earlier min-h-[8.75rem] flex-1 flex-col gap-1.5 border-t border-line px-2.5 py-2">
      <span className="panel-title shrink-0">{t("earlierPhotos")}</span>
      <ul className="grid min-h-0 flex-1 auto-rows-[0] grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] grid-rows-[repeat(auto-fill,5.75rem)] gap-x-1.5 overflow-hidden">
        {photos.slice(0, max).map((photo) => {
          const selected = photo.id === selectedId;
          const ageMs = now - photo.capturedAt;
          return (
            <li key={photo.id} className="min-h-0 overflow-hidden">
              <button
                type="button"
                onClick={() => onSelect(photo.id)}
                aria-pressed={selected}
                title={`${callsign} · ${formatDateUTC(photo.capturedAt)} ${formatTimeUTC(photo.capturedAt)}`}
                className={`block h-[5.5rem] w-full rounded-md border p-0.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
                  selected ? "border-text" : "border-line hover:border-line-2"
                }`}
              >
                <PhotoFrame photo={photo} callsign={callsign} sizes="10vw" hud="none" eager className="h-[4.1rem] w-full" />
                <span className="mt-0.5 flex items-center gap-1 px-0.5 text-2xs leading-tight">
                  <span className="readout shrink-0 text-muted">{formatTimeUTC(photo.capturedAt)}</span>
                  {/* the columns are wide enough for both; should one ever not be, it keeps the time and drops the age */}
                  <span className="fits readout h-[1.25em] items-center justify-end" style={{ color: ageColor(ageMs) }}>
                    <span>{formatAgeCoarse(ageMs, locale)}</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
