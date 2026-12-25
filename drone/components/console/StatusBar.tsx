"use client";

import type { LinkState } from "@/hooks/usePhotoFeed";
import { SCALE_MIN, SCALE_STEP, type UiScale, type WallSettings } from "@/hooks/useWallSettings";
import { formatTimeUTC } from "@/lib/format";
import { useLocale } from "./LocaleContext";

interface Props {
  link: LinkState;
  /** This station was started as a demo: everything on screen is sample data */
  demo: boolean;
  /** When the most recent photo reached the ground station */
  lastReceivedAt: number | null;
  totalPhotos: number;
  dronesReporting: number;
  droneCount: number;
  settings: WallSettings;
  ui: UiScale;
  /** The window is wide enough, at the current text size, to show the side panels at all */
  roomForPanels: boolean;
  onChange: (patch: Partial<WallSettings>) => void;
  fullscreen: { active: boolean; supported: boolean; toggle: () => void };
}

const LINK_STYLE: Record<LinkState, { dot: string; text: string; blink: boolean }> = {
  live: { dot: "bg-ok", text: "text-ok", blink: false },
  polling: { dot: "bg-warn", text: "text-warn", blink: false },
  connecting: { dot: "bg-warn", text: "text-warn", blink: true },
  offline: { dot: "bg-danger", text: "text-danger", blink: true },
};

/**
 * Bottom bar: on the left, whether the wall is in touch with the ground station;
 * on the right, how this screen shows the wall. The display controls live here
 * rather than in a side panel because they must stay reachable when the panels
 * are hidden. None of them filters or alters the photos.
 */
export function StatusBar({ link, demo, lastReceivedAt, totalPhotos, dronesReporting, droneCount, settings, ui, roomForPanels, onChange, fullscreen }: Props) {
  const { t } = useLocale();
  const style = LINK_STYLE[link];
  const step = (dir: 1 | -1) => onChange({ scale: Math.round((ui.scale + dir * SCALE_STEP) * 10) / 10 });

  return (
    <footer className="flex h-9 shrink-0 items-center justify-between gap-4 border-t border-line bg-panel px-3 text-xs whitespace-nowrap">
      {/* clipped, never wrapped, when the text is large: the controls on the right keep their place */}
      <div className="flex min-w-0 items-center gap-4 overflow-hidden">
        {demo && <span className="tag shrink-0 border border-warn/40 bg-warn/10 text-warn">{t("demoFeed")}</span>}
        <span className={`flex shrink-0 items-center gap-1.5 font-semibold ${style.text}`} role="status">
          <span className={`inline-block h-2 w-2 rounded-full ${style.dot} ${style.blink ? "blink" : ""}`} />
          {t(`link_${link}`)}
        </span>
        <span className="shrink-0 text-muted">
          {t("lastReceived")} <span className="readout text-text">{lastReceivedAt !== null ? formatTimeUTC(lastReceivedAt) : "—"}</span>
        </span>
        <span className="shrink-0 text-muted">
          {t("photosStored")} <span className="readout text-text">{totalPhotos}</span> · {t("drones")}{" "}
          <span className="readout text-text">
            {dronesReporting}/{droneCount}
          </span>
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <div className="seg" role="group" aria-label={t("layout")}>
          <button type="button" aria-pressed={settings.layout === "grid"} onClick={() => onChange({ layout: "grid" })}>
            {t("layout_grid")}
          </button>
          <button type="button" aria-pressed={settings.layout === "focus"} onClick={() => onChange({ layout: "focus" })}>
            {t("layout_focus")}
          </button>
        </div>
        {settings.layout === "focus" && (
          <button type="button" className="btn !px-2 !py-1" aria-pressed={settings.followNewest} onClick={() => onChange({ followNewest: !settings.followNewest })} title={t("followNewestHint")}>
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${settings.followNewest ? "bg-accent" : "bg-dim"}`} />
            {t("followNewest")}
          </button>
        )}
        <button
          type="button"
          className="btn !px-2 !py-1"
          aria-pressed={settings.panels && roomForPanels}
          disabled={!roomForPanels}
          onClick={() => onChange({ panels: !settings.panels })}
          title={roomForPanels ? "P" : t("noRoomForPanels")}
        >
          <span className={`inline-block h-1.5 w-1.5 rounded-full ${settings.panels && roomForPanels ? "bg-accent" : "bg-dim"}`} />
          {t("sidePanels")}
        </button>
        <div className="seg" role="group" aria-label={t("textSize")} title={t("textSize")}>
          <button type="button" onClick={() => step(-1)} disabled={ui.scale <= SCALE_MIN} aria-label={`${t("textSize")} −`}>
            A−
          </button>
          <button type="button" aria-pressed={settings.scale === null} onClick={() => onChange({ scale: null })}>
            {t("auto")}
          </button>
          <button type="button" onClick={() => step(1)} disabled={ui.scale >= ui.max} aria-label={`${t("textSize")} +`}>
            A+
          </button>
        </div>
        <span className="readout w-9 text-right text-muted">{Math.round(ui.scale * 100)}%</span>
        {fullscreen.supported && (
          <button type="button" className="btn !px-2 !py-1" aria-pressed={fullscreen.active} onClick={fullscreen.toggle}>
            ⛶ {fullscreen.active ? t("exitFullscreen") : t("fullscreen")}
          </button>
        )}
      </div>
    </footer>
  );
}
