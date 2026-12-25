"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FeedWall } from "@/components/feed/FeedWall";
import { SnapshotViewer } from "@/components/snapshot/SnapshotViewer";
import { useFullscreen, useIdlePointer, useScreenWakeLock } from "@/hooks/useDisplay";
import { useNow } from "@/hooks/useNow";
import { usePhotoFeed } from "@/hooks/usePhotoFeed";
import { useStationStatus } from "@/hooks/useStationStatus";
import { useUiScale, useWallSettings, type WallSettings } from "@/hooks/useWallSettings";
import { droneKey } from "@/lib/photos/identity";
import { isNewArrival } from "@/lib/photos/view";
import { DetailPanel } from "./DetailPanel";
import { FleetPanel } from "./FleetPanel";
import { Header } from "./Header";
import { LocaleContext, makeLocaleCtx, useLocale } from "./LocaleContext";
import { SightingsList } from "./SightingsList";
import { StationCard } from "./StationCard";
import { StatusBar } from "./StatusBar";

/** Below this many rem of window width the side panels give way to the frames (the design is 80 rem wide) */
const MIN_WIDTH_FOR_PANELS_REM = 68;

/**
 * The ground-station wall. Everything on it comes from the photo store behind
 * `/api/photos`: the photos the drones' phones uploaded and the metadata sent with
 * them. Nothing is simulated and nothing is inferred about a photo's content.
 */
export function Console() {
  const feed = usePhotoFeed();
  const { status: station, unavailable } = useStationStatus(feed.totalPhotos);
  const [settings, patchSettings] = useWallSettings();
  const ui = useUiScale(settings.scale);
  const now = useNow(feed.clockOffsetMs);
  const fullscreen = useFullscreen();
  useScreenWakeLock();
  useIdlePointer();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Operator's explicit choice of drone for the big frame, stamped so a later arrival can outrank it */
  const [pick, setPick] = useState<{ key: string; at: number } | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const localeCtx = useMemo(() => makeLocaleCtx(settings.locale), [settings.locale]);

  const { photos, drones } = feed;

  // Derived: if the selected photo drops out of what the wall holds, the panel simply closes.
  const selected = useMemo(() => photos.find((p) => p.id === selectedId) ?? null, [photos, selectedId]);
  const selectedIndex = selected ? photos.indexOf(selected) : -1;

  // Which drone owns the big frame: whichever happened last — the operator's pick or, with
  // follow-newest on, a photo arriving. Before either has happened on this screen: the drone
  // with the newest photo when following, otherwise the first drone that has delivered one,
  // so that with follow-newest off the frame stays where it is.
  const arrival = settings.followNewest ? feed.lastArrival : null;
  const isTile = (key: string) => drones.some((d) => d.key === key);
  const focusedKey =
    (arrival && (!pick || arrival.at > pick.at) && isTile(arrival.droneKey) ? arrival.droneKey : null) ??
    (pick && isTile(pick.key) ? pick.key : null) ??
    (settings.followNewest && photos[0] ? droneKey(photos[0].droneId, photos[0].systemId) : null) ??
    drones.find((d) => d.photoCount > 0)?.key ??
    drones[0]?.key ??
    null;
  const focusDrone = useCallback((key: string) => setPick({ key, at: Date.now() }), []);
  const changeSettings = useCallback(
    (patch: Partial<WallSettings>) => {
      // Turning follow-newest off means "stay on this drone": the one in the big frame right now becomes the operator's pick.
      if (patch.followNewest === false && focusedKey) setPick({ key: focusedKey, at: Date.now() });
      patchSettings(patch);
    },
    [focusedKey, patchSettings],
  );

  const step = useCallback(
    (dir: 1 | -1) => {
      if (!photos.length) return;
      const i = photos.findIndex((p) => p.id === selectedId);
      const next = i < 0 ? (dir > 0 ? 0 : photos.length - 1) : (i + dir + photos.length) % photos.length;
      setSelectedId(photos[next].id);
    },
    [photos, selectedId],
  );

  const expand = useCallback((id: string) => {
    setSelectedId(id);
    setViewerOpen(true);
  }, []);

  // At large text sizes the side panels would squeeze the frames to nothing; the photos win.
  const roomForPanels = ui.widthRem >= MIN_WIDTH_FOR_PANELS_REM;
  const panels = settings.panels && roomForPanels;
  const wantPanels = settings.panels;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {
        // Esc peels back one layer: viewer first, then the selection
        if (viewerOpen) setViewerOpen(false);
        else setSelectedId(null);
      } else if (e.key === "ArrowDown" || e.key === "j" || (viewerOpen && e.key === "ArrowRight")) {
        e.preventDefault();
        step(1);
      } else if (e.key === "ArrowUp" || e.key === "k" || (viewerOpen && e.key === "ArrowLeft")) {
        e.preventDefault();
        step(-1);
      } else if (e.key === "f" || e.key === "F") {
        if (selectedId) setViewerOpen((v) => !v);
      } else if (e.key === "p" || e.key === "P") {
        patchSettings({ panels: !wantPanels });
      } else if (!viewerOpen && /^[1-9]$/.test(e.key)) {
        const d = drones[Number(e.key) - 1];
        if (d) focusDrone(d.key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, viewerOpen, selectedId, drones, focusDrone, wantPanels, patchSettings]);

  const newCount = photos.reduce((n, p) => n + (isNewArrival(p, now) ? 1 : 0), 0);
  const lastReceivedAt = drones.reduce<number | null>((m, d) => (d.lastReceivedAt !== null && (m === null || d.lastReceivedAt > m) ? d.lastReceivedAt : m), null);
  const demo = station?.demo ?? unavailable?.demo ?? false;
  const storeError = unavailable?.message ?? feed.error;

  return (
    <LocaleContext.Provider value={localeCtx}>
      <div className="flex h-full flex-col bg-bg text-text">
        <Header now={now} newCount={newCount} onLocale={(locale) => patchSettings({ locale })} />
        <Banners demo={demo} offline={feed.link === "offline"} storeError={storeError} />

        <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: panels ? "15rem minmax(0, 1fr) 20rem" : "minmax(0, 1fr)" }}>
          {panels && (
            <aside className="min-h-0 overflow-y-auto border-r border-line bg-panel">
              <StationCard station={station} totalPhotos={feed.totalPhotos} />
              <FleetPanel drones={drones} now={now} rosterConfigured={feed.rosterConfigured} focusedKey={focusedKey} onFocus={focusDrone} />
            </aside>
          )}

          <main className="relative min-h-0 min-w-0">
            <FeedWall
              loaded={feed.loaded}
              drones={drones}
              photos={photos}
              now={now}
              layout={settings.layout}
              panels={panels}
              focusedKey={focusedKey}
              selectedId={selectedId}
              rosterConfigured={feed.rosterConfigured}
              station={station}
              // with the side panels hidden there is no detail panel to select into: open the photo itself
              onSelect={panels ? setSelectedId : expand}
              onFocus={focusDrone}
              onExpand={expand}
            />
          </main>

          {panels && (
            <aside className="flex min-h-0 flex-col overflow-y-auto border-l border-line bg-panel">
              {selected ? (
                <DetailPanel
                  photo={selected}
                  now={now}
                  onClose={() => setSelectedId(null)}
                  onPrev={() => step(-1)}
                  onNext={() => step(1)}
                  onExpand={() => setViewerOpen(true)}
                />
              ) : (
                <SelectHint />
              )}
              <SightingsList photos={photos} totalPhotos={feed.totalPhotos} now={now} selectedId={selectedId} onSelect={setSelectedId} />
            </aside>
          )}
        </div>

        <StatusBar
          link={feed.link}
          demo={demo}
          lastReceivedAt={lastReceivedAt}
          totalPhotos={feed.totalPhotos}
          dronesReporting={drones.filter((d) => d.photoCount > 0).length}
          droneCount={drones.length}
          settings={settings}
          ui={ui}
          roomForPanels={roomForPanels}
          onChange={changeSettings}
          fullscreen={fullscreen}
        />

        {viewerOpen && selected && (
          <SnapshotViewer
            photo={selected}
            now={now}
            position={selectedIndex + 1}
            count={photos.length}
            fullscreen={fullscreen}
            onClose={() => setViewerOpen(false)}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
          />
        )}
      </div>
    </LocaleContext.Provider>
  );
}

/** Conditions a passive screen must not hide: sample data, a dead link, a store that cannot be used. */
function Banners({ demo, offline, storeError }: { demo: boolean; offline: boolean; storeError: string | null }) {
  const { t } = useLocale();
  return (
    <>
      {demo && (
        <div className="shrink-0 border-b border-warn/40 bg-warn/15 px-4 py-1 text-center text-sm font-semibold tracking-wider text-warn" role="status">
          {t("demoBanner")}
        </div>
      )}
      {storeError && (
        <div className="shrink-0 border-b border-danger/50 bg-danger/15 px-4 py-1.5 text-center text-sm text-danger" role="alert">
          <span className="font-semibold">{t("storeError")}</span>
          <span className="readout ml-2 text-xs break-words text-danger/90">{storeError}</span>
        </div>
      )}
      {offline && (
        <div className="blink shrink-0 border-b border-danger/50 bg-danger/15 px-4 py-1 text-center text-sm font-semibold text-danger" role="alert">
          {t("offlineBanner")}
        </div>
      )}
    </>
  );
}

function SelectHint() {
  const { t } = useLocale();
  return (
    <div className="shrink-0 border-b border-line p-3">
      <div className="flex items-start gap-3 rounded-md border border-dashed border-line-2 bg-panel-2 p-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-drone/40 bg-drone/10">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-drone" />
        </div>
        <div>
          <div className="text-sm font-semibold text-text">{t("photo")}</div>
          <p className="mt-1 text-xs leading-relaxed text-muted">{t("selectHint")}</p>
          <p className="mt-1 text-2xs text-dim">{t("keysHint")}</p>
        </div>
      </div>
    </div>
  );
}
