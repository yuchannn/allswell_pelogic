"use client";

import { formatBytes, formatTimeUTC } from "@/lib/format";
import type { StationStatus } from "@/lib/photos/types";
import { uploadUrls } from "@/lib/photos/view";
import { useLocale } from "./LocaleContext";

/** Free space below which the readout turns amber, then red */
const DISK_WARN_BYTES = 5 * 1024 ** 3;
const DISK_DANGER_BYTES = 1024 ** 3;

/**
 * The ground station itself: where the phones should upload to, how many photos
 * it holds, and whether it has been turning uploads away.
 */
export function StationCard({ station, totalPhotos }: { station: StationStatus | null; totalPhotos: number }) {
  const { t } = useLocale();
  const urls = uploadUrls(station);
  const free = station?.disk?.freeBytes ?? null;

  return (
    <section className="border-b border-line p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="panel-title">{t("station")}</h2>
        {station && (
          <span className={`tag border ${station.demo ? "border-warn/50 bg-warn/10 text-warn" : "border-drone/50 bg-drone/10 text-drone"}`}>
            {station.demo ? t("stationDemo") : t("stationLive")}
          </span>
        )}
      </div>

      {!station ? (
        <p className="text-xs text-muted">{t("connecting")}</p>
      ) : (
        <>
          <div className="mb-2">
            <div className="text-2xs text-dim">{t("uploadUrl")}</div>
            {urls.length ? (
              urls.slice(0, 3).map((u) => (
                // if it has to wrap, wrap between the address and the path rather than mid-word
                <div key={u} className="readout text-xs leading-snug text-accent select-all">
                  {u.slice(0, u.length - station.uploadPath.length)}
                  <wbr />
                  {station.uploadPath}
                </div>
              ))
            ) : (
              <div className="readout text-xs text-muted">{station.uploadPath}</div>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            {/* from the live feed rather than the periodic status, so it never trails the sightings list */}
            <Stat k={t("photosStored")} v={Math.max(totalPhotos, station.totalPhotos)} />
            <Stat
              k={t("diskFree")}
              v={free !== null ? formatBytes(free) : "—"}
              tone={free === null ? "" : free < DISK_DANGER_BYTES ? "font-semibold text-danger" : free < DISK_WARN_BYTES ? "text-warn" : ""}
            />
            {/* both counted since this station process started */}
            <Stat k={t("duplicates")} v={station.counters.duplicates} title={t("sinceStart")} />
            <Stat k={t("rejected")} v={station.counters.rejected} tone={station.counters.rejected ? "font-semibold text-warn" : ""} title={t("sinceStart")} />
          </dl>

          {station.lastRejection && (
            <div className="mt-2 rounded-md border border-warn/40 bg-warn/10 px-2 py-1.5 text-2xs leading-snug text-warn">
              <span className="font-semibold">
                {t("lastRejection")} · <span className="readout">{formatTimeUTC(station.lastRejection.at)}</span>
              </span>
              <span className="mt-0.5 line-clamp-4 block break-words text-warn/85">{station.lastRejection.reason}</span>
            </div>
          )}

          {station.configWarnings.map((w) => (
            <div key={w} className="mt-2 rounded-md border border-warn/40 bg-warn/10 px-2 py-1.5 text-2xs leading-snug break-words text-warn">
              {w}
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function Stat({ k, v, tone = "", title }: { k: string; v: React.ReactNode; tone?: string; title?: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-2" title={title}>
      <dt className="truncate text-2xs text-dim">{k}</dt>
      <dd className={`readout shrink-0 text-sm ${tone || "text-text"}`}>{v}</dd>
    </div>
  );
}
