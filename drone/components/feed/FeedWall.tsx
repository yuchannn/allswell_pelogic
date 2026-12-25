"use client";

import { useMemo } from "react";
import { useLocale } from "@/components/console/LocaleContext";
import { DeltaMark } from "@/components/console/Logo";
import type { Layout } from "@/hooks/useWallSettings";
import { droneKey } from "@/lib/photos/identity";
import type { DroneSummary, PhotoRecord, StationStatus } from "@/lib/photos/types";
import { uploadUrls } from "@/lib/photos/view";
import { DroneChip, DroneTile } from "./DroneTile";

interface Props {
  /** False until the ground station has answered for the first time */
  loaded: boolean;
  drones: DroneSummary[];
  /** Newest first */
  photos: PhotoRecord[];
  now: number;
  layout: Layout;
  /** Side panels visible — the frames then share the screen with them */
  panels: boolean;
  /** Drone shown large (focus) / outlined (grid) */
  focusedKey: string | null;
  selectedId: string | null;
  rosterConfigured: boolean;
  station: StationStatus | null;
  onSelect: (id: string) => void;
  onFocus: (key: string) => void;
  onExpand: (id: string) => void;
}

/**
 * The centre stage: one tile per aircraft, each showing the newest photo that
 * aircraft has delivered.
 */
export function FeedWall({ loaded, drones, photos, now, layout, panels, focusedKey, selectedId, rosterConfigured, station, onSelect, onFocus, onExpand }: Props) {
  // Photos per tile, newest first (the feed is already in that order)
  const byDrone = useMemo(() => {
    const m = new Map<string, PhotoRecord[]>();
    for (const p of photos) {
      const key = droneKey(p.droneId, p.systemId);
      const list = m.get(key);
      if (list) list.push(p);
      else m.set(key, [p]);
    }
    return m;
  }, [photos]);

  if (!drones.length) return <Waiting loaded={loaded} station={station} />;

  // Share of the screen's width the frames have to themselves, for choosing image renditions
  const stageVw = panels ? 56 : 100;
  const cols = drones.length <= 1 ? 1 : drones.length <= 4 ? 2 : 3;
  const rows = Math.ceil(drones.length / cols);

  const tile = (drone: DroneSummary, large: boolean, sizes: string, earlier: boolean) => (
    <DroneTile
      key={drone.key}
      drone={drone}
      index={drones.indexOf(drone) + 1}
      photos={byDrone.get(drone.key) ?? []}
      now={now}
      selectedId={selectedId}
      focused={drone.key === focusedKey}
      large={large}
      earlier={earlier}
      sizes={sizes}
      flagUnlisted={rosterConfigured && !drone.listed}
      className={large ? "flex-1" : ""}
      onSelect={onSelect}
      onFocus={() => onFocus(drone.key)}
      onExpand={onExpand}
    />
  );

  const focused = drones.find((d) => d.key === focusedKey) ?? drones[0];
  const others = drones.filter((d) => d !== focused);

  return (
    <div className="h-full w-full overflow-hidden bg-bg">
      {layout === "grid" || drones.length === 1 ? (
        <div
          className="grid h-full w-full gap-2 p-2"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
        >
          {/* a single row of tiles is tall: the room under each frame goes to that drone's earlier photos */}
          {drones.map((d) => tile(d, false, `${Math.ceil(stageVw / cols)}vw`, rows === 1))}
        </div>
      ) : (
        <div className="flex h-full w-full flex-col gap-2 p-2">
          {/*
            One photo as large as the screen allows; the other drones stay in view as thumbnails.
            Every drone's large tile is kept mounted and only the focused one is visible, so when the
            focus moves — by hand or by following the newest photo — its picture is already there.
          */}
          <div className="relative min-h-0 flex-1">
            {drones.map((d) => (
              <div key={d.key} className={`absolute inset-0 flex ${d === focused ? "" : "invisible"}`}>
                {tile(d, true, `${stageVw}vw`, false)}
              </div>
            ))}
          </div>
          <div className="grid h-[5.75rem] shrink-0 gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(others.length, 2)}, minmax(0, 1fr))` }}>
            {others.map((d) => (
              <DroneChip key={d.key} drone={d} index={drones.indexOf(d) + 1} now={now} onFocus={() => onFocus(d.key)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Nothing to show yet: say so, and say where the phones should send their photos. */
function Waiting({ loaded, station }: { loaded: boolean; station: StationStatus | null }) {
  const { t } = useLocale();
  const urls = uploadUrls(station);
  return (
    <div className="flex h-full w-full items-center justify-center bg-bg p-6">
      <div className="flex max-w-[44rem] flex-col items-center gap-4 rounded-md border border-dashed border-line-2 bg-panel-2 px-10 py-8 text-center">
        <DeltaMark className="h-12 w-12 opacity-80" />
        {loaded ? (
          <>
            <h2 className="text-2xl font-semibold text-text">{t("waitingTitle")}</h2>
            <p className="text-base leading-relaxed text-muted">{t("waitingBody")}</p>
            {urls.length > 0 && (
              <div className="mt-1 flex flex-col items-center gap-1.5">
                <span className="panel-title">{t("uploadUrl")}</span>
                {urls.map((u) => (
                  <span key={u} className="readout text-xl font-semibold text-accent select-all">
                    {u}
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="readout text-base tracking-wider text-muted">{t("connecting")}</p>
        )}
      </div>
    </div>
  );
}
