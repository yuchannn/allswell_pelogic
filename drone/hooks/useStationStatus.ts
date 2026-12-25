"use client";

import { useEffect, useState } from "react";
import type { StationStatus } from "@/lib/photos/types";

const REFRESH_MS = 10_000;

export interface StationState {
  status: StationStatus | null;
  /** The station answered but its photo store is unusable; `message` says why */
  unavailable: { message: string; demo: boolean } | null;
}

/**
 * The ground station's own health: addresses, disk space, upload counters.
 * Refreshed every few seconds, and at once whenever `trigger` changes (the wall
 * passes its photo count, so the counters keep step with the feed).
 */
export function useStationStatus(trigger: number): StationState {
  const [state, setState] = useState<StationState>({ status: null, unavailable: null });

  useEffect(() => {
    let disposed = false;
    const load = async () => {
      try {
        const res = await fetch("/api/status", { cache: "no-store", signal: AbortSignal.timeout(8_000) });
        const body = (await res.json()) as StationStatus | { message?: string; demo?: boolean };
        if (disposed) return;
        if (res.ok) setState({ status: body as StationStatus, unavailable: null });
        else {
          const failure = body as { message?: string; demo?: boolean };
          setState((prev) => ({ status: prev.status, unavailable: { message: failure.message ?? `HTTP ${res.status}`, demo: failure.demo === true } }));
        }
      } catch {
        // unreachable: the feed's link state already reports that; keep showing the last known status
      }
    };
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [trigger]);

  return state;
}
