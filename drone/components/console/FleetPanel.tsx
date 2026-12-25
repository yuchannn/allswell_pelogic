"use client";

import { AGE, ageColor } from "@/lib/age";
import { formatAgeShort, formatBearing, formatLat, formatLon, formatTimeUTC } from "@/lib/format";
import type { DroneSummary } from "@/lib/photos/types";
import { clockAhead } from "@/lib/photos/view";
import { useLocale } from "./LocaleContext";

interface Props {
  drones: DroneSummary[];
  now: number;
  rosterConfigured: boolean;
  /** Drone whose frame is highlighted / enlarged on the feed wall */
  focusedKey: string | null;
  onFocus: (key: string) => void;
}

/**
 * Fleet status as far as the photos tell it: when each aircraft last delivered,
 * from where, and how many photos it has sent. Battery, link quality and flight
 * state are not part of the upload, so they are not shown.
 */
export function FleetPanel({ drones, now, rosterConfigured, focusedKey, onFocus }: Props) {
  const { t } = useLocale();
  return (
    <section className="border-b border-line p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="panel-title">{t("fleet")}</h2>
        <span className="readout text-2xs text-dim">
          {drones.filter((d) => d.photoCount > 0).length}/{drones.length} ▲
        </span>
      </div>
      {drones.length === 0 ? (
        <p className="text-xs text-muted">{t("noPhotosYet")}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {drones.map((d, i) => (
            <DroneCard key={d.key} drone={d} index={i + 1} now={now} flagUnlisted={rosterConfigured && !d.listed} focused={d.key === focusedKey} onFocus={() => onFocus(d.key)} />
          ))}
        </div>
      )}
    </section>
  );
}

function DroneCard({
  drone: d,
  index,
  now,
  flagUnlisted,
  focused,
  onFocus,
}: {
  drone: DroneSummary;
  index: number;
  now: number;
  flagUnlisted: boolean;
  focused: boolean;
  onFocus: () => void;
}) {
  const { t, locale } = useLocale();
  const latest = d.latest;
  const sinceReceived = d.lastReceivedAt !== null ? now - d.lastReceivedAt : null;
  const reporting = sinceReceived !== null && sinceReceived < AGE.freshMs;
  const ageMs = latest ? now - latest.capturedAt : 0;
  const skewed = latest !== null && clockAhead(latest);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={focused}
      aria-label={`${d.callsign} · ${t("focusDrone")}`}
      title={`${t("focusDrone")} · ${index}`}
      onClick={onFocus}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onFocus();
        }
      }}
      className={`cursor-pointer rounded-md border bg-panel-2 p-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
        focused ? "border-accent-2/70 bg-panel-3" : "border-line hover:border-line-2"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <svg viewBox="-7 -8 14 16" aria-hidden="true" className="h-3.5 w-3.5 shrink-0">
            <path d="M0 -8 L7 7 L0 3.5 L-7 7 Z" fill={reporting ? "var(--color-drone)" : "var(--color-dim)"} />
          </svg>
          <span className="readout truncate text-base font-semibold text-text">{d.callsign}</span>
          <span className="readout text-2xs text-dim">{index}</span>
        </div>
        <span className="tag border border-line-2 bg-panel-3 text-muted">SYS {d.systemId}</span>
      </div>

      {latest ? (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          <Row k={t("lastPhoto")}>
            {/* time and age side by side; an age too long for that (many hours) goes underneath instead of being cut */}
            <span className="flex flex-wrap justify-end gap-x-[1ch]">
              <span>{formatTimeUTC(latest.capturedAt)}</span>
              {!skewed && <span style={{ color: ageColor(ageMs) }}>{formatAgeShort(ageMs, locale)}</span>}
            </span>
          </Row>
          <Row k={t("position")}>
            {latest.position ? (
              <>
                {formatLat(latest.position.lat)}
                <br />
                {formatLon(latest.position.lon)}
              </>
            ) : (
              <span className="text-warn">{t("positionUnknown")}</span>
            )}
          </Row>
          {/* altitude and heading are optional in the upload: each is listed only when the phone sent it */}
          {(latest.altM !== null || latest.headingDeg !== null) && (
            <Row k={[latest.altM !== null ? t("altitude") : null, latest.headingDeg !== null ? t("heading") : null].filter(Boolean).join(" · ")}>
              {[latest.altM !== null ? `${Math.round(latest.altM)} m` : null, latest.headingDeg !== null ? formatBearing(latest.headingDeg) : null]
                .filter(Boolean)
                .join(" · ")}
            </Row>
          )}
          <Row k={t("photos")}>{d.photoCount}</Row>
        </dl>
      ) : (
        <div className="mt-2 text-xs text-muted">{t("noPhotosYet")}</div>
      )}

      {(flagUnlisted || skewed || d.otherSystemIds.length > 0 || d.otherCallsigns.length > 0) && (
        <ul className="mt-2 flex flex-col gap-0.5 text-2xs leading-snug text-warn">
          {flagUnlisted && <li>⚠ {t("unlisted")}</li>}
          {skewed && <li>⚠ {t("clockSkew")}</li>}
          {d.otherSystemIds.length > 0 && (
            <li>
              ⚠ {t("alsoSystemIds")} <span className="readout">{d.otherSystemIds.join(", ")}</span>
            </li>
          )}
          {d.otherCallsigns.length > 0 && (
            <li>
              ⚠ {t("alsoCallsigns")} <span className="readout">{d.otherCallsigns.join(", ")}</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="whitespace-nowrap text-dim">{k}</dt>
      <dd className="readout truncate text-right whitespace-nowrap text-text">{children}</dd>
    </>
  );
}
