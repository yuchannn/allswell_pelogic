"use client";

import { PhotoFrame, photoUrl } from "@/components/snapshot/PhotoFrame";
import { ageBucket, ageColor } from "@/lib/age";
import { formatAgeLong, formatBearing, formatBytes, formatDateUTC, formatDuration, formatLat, formatLon, formatTimeUTC } from "@/lib/format";
import { normalizeCallsign } from "@/lib/photos/identity";
import type { PhotoRecord } from "@/lib/photos/types";
import { clockAhead, isNewArrival } from "@/lib/photos/view";
import { useLocale } from "./LocaleContext";

interface Props {
  photo: PhotoRecord;
  now: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onExpand: () => void;
}

/** Everything the ground station knows about one photo — and, explicitly, what it does not. */
export function DetailPanel({ photo, now, onClose, onPrev, onNext, onExpand }: Props) {
  const { t, locale } = useLocale();
  const callsign = normalizeCallsign(photo.droneId);
  const ageMs = now - photo.capturedAt;
  const skewed = clockAhead(photo);

  return (
    <section className="fade-in flex shrink-0 flex-col border-b border-line" aria-label={t("photo")}>
      <div className="flex items-center justify-between px-3 pt-2.5 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-drone" />
          <h2 className="panel-title">{t("photo")}</h2>
          {isNewArrival(photo, now) && <span className="tag blink border border-accent/50 bg-accent/15 text-accent">{t("newTag")}</span>}
        </div>
        <div className="flex items-center gap-1">
          <IconBtn label={t("prev")} onClick={onPrev}>
            ▲
          </IconBtn>
          <IconBtn label={t("next")} onClick={onNext}>
            ▼
          </IconBtn>
          <IconBtn label={t("viewFullscreen")} onClick={onExpand}>
            ⛶
          </IconBtn>
          <IconBtn label={t("close")} onClick={onClose}>
            ✕
          </IconBtn>
        </div>
      </div>

      <div className="px-3">
        <div
          role="button"
          tabIndex={0}
          onClick={onExpand}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onExpand();
            }
          }}
          aria-label={t("viewFullscreen")}
          title={t("viewFullscreen")}
          className="block w-full cursor-zoom-in rounded-md bg-black outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <PhotoFrame photo={photo} callsign={callsign} sizes="25vw" hud="none" eager className="h-[9.5rem] w-full" />
        </div>
      </div>

      <div className="px-3 pt-2.5 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="readout truncate text-xl leading-tight font-bold text-text">{callsign}</div>
            <div className="readout text-xs text-muted">SYS {photo.systemId}</div>
          </div>
          <div className="text-right">
            <div className="readout text-xl leading-tight font-bold text-text">{formatTimeUTC(photo.capturedAt)}</div>
            <div className="readout text-xs text-muted">{formatDateUTC(photo.capturedAt)}</div>
          </div>
        </div>

        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <Item
            k={t("photoAge")}
            v={skewed ? <span className="text-warn">{t("clockSkewTag")}</span> : <span style={{ color: ageColor(ageMs) }}>{formatAgeLong(ageMs, locale)}</span>}
            sub={skewed ? t("clockSkew") : t(`ageBucket_${ageBucket(ageMs)}`)}
            warn={skewed}
          />
          <Item
            k={t("position")}
            v={
              photo.position ? (
                <>
                  {formatLat(photo.position.lat)}
                  <br />
                  {formatLon(photo.position.lon)}
                </>
              ) : (
                <span className="text-warn">{t("positionUnknown")}</span>
              )
            }
          />
          <Item k={t("receivedAt")} v={formatTimeUTC(photo.receivedAt)} sub={skewed ? undefined : `${t("downlink")} ${formatDuration(photo.receivedAt - photo.capturedAt)}`} />
          <Item
            k={`${t("altitude")} · ${t("heading")}`}
            v={`${photo.altM !== null ? `${Math.round(photo.altM)} m` : "—"} · ${photo.headingDeg !== null ? formatBearing(photo.headingDeg) : "—"}`}
          />
          <Item k={t("imageSize")} v={photo.width && photo.height ? `${photo.width} × ${photo.height}` : "—"} sub={formatBytes(photo.bytes)} />
          {/* stated outright so an empty field is never read as "analysed, nothing found" */}
          <Item k={t("classifier")} v={<span className="text-muted">—</span>} sub={t("classifierNone")} wrapSub />
        </dl>

        <div className="mt-2.5 text-2xs text-dim">{t("photoId")}</div>
        <div className="readout text-xs break-all text-muted select-all">{photo.photoId}</div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={onExpand}>
            ⛶ {t("viewFullscreen")}
          </button>
          <a className="btn" href={photoUrl(photo.id)} target="_blank" rel="noreferrer">
            {t("openOriginal")}
          </a>
        </div>
      </div>
    </section>
  );
}

function Item({ k, v, sub, warn = false, wrapSub = false }: { k: string; v: React.ReactNode; sub?: string; warn?: boolean; wrapSub?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-2xs text-dim">{k}</dt>
      <dd className="readout text-sm text-text">{v}</dd>
      {sub && <dd className={`text-2xs leading-snug ${warn ? "text-warn" : "text-muted"} ${warn || wrapSub ? "" : "truncate"}`}>{sub}</dd>}
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded border border-line text-xs text-muted transition-colors hover:bg-panel-3 hover:text-text"
    >
      {children}
    </button>
  );
}
