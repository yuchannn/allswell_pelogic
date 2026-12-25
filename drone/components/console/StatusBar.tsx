"use client";

import type { LinkState } from "@/hooks/usePhotoFeed";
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
  panels: boolean;
  onPanels: (visible: boolean) => void;
  fullscreen: { active: boolean; supported: boolean; toggle: () => void };
}

const LINK_STYLE: Record<LinkState, { dot: string; text: string; blink: boolean }> = {
  live: { dot: "bg-ok", text: "text-ok", blink: false },
  polling: { dot: "bg-warn", text: "text-warn", blink: false },
  connecting: { dot: "bg-warn", text: "text-warn", blink: true },
  offline: { dot: "bg-danger", text: "text-danger", blink: true },
};

export function StatusBar({ link, demo, lastReceivedAt, totalPhotos, dronesReporting, droneCount, panels, onPanels, fullscreen }: Props) {
  const { t } = useLocale();
  const style = LINK_STYLE[link];
  return (
    <footer className="flex h-9 shrink-0 items-center justify-between gap-4 border-t border-line bg-panel px-3 text-xs">
      <div className="flex min-w-0 items-center gap-4">
        {demo && <span className="tag border border-warn/40 bg-warn/10 text-warn">{t("demoFeed")}</span>}
        <span className={`flex items-center gap-1.5 font-semibold ${style.text}`} role="status">
          <span className={`inline-block h-2 w-2 rounded-full ${style.dot} ${style.blink ? "blink" : ""}`} />
          {t(`link_${link}`)}
        </span>
        <span className="truncate text-muted">
          {t("lastReceived")} <span className="readout text-text">{lastReceivedAt !== null ? formatTimeUTC(lastReceivedAt) : "—"}</span>
        </span>
        <span className="truncate text-muted">
          {t("photosStored")} <span className="readout text-text">{totalPhotos}</span> · {t("drones")}{" "}
          <span className="readout text-text">
            {dronesReporting}/{droneCount}
          </span>
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-dim">{t("stationDisplay")}</span>
        <button type="button" className="btn !px-2 !py-0.5" aria-pressed={panels} onClick={() => onPanels(!panels)} title="P">
          {t("sidePanels")} <span className="readout text-2xs text-dim">P</span>
        </button>
        {fullscreen.supported && (
          <button type="button" className="btn !px-2 !py-0.5" aria-pressed={fullscreen.active} onClick={fullscreen.toggle}>
            ⛶ {fullscreen.active ? t("exitFullscreen") : t("fullscreen")}
          </button>
        )}
      </div>
    </footer>
  );
}
