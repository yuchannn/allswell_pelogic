"use client";

import { useEffect, useReducer, useState } from "react";
import { droneKey } from "@/lib/photos/identity";
import type { ArrivalEvent, DroneSummary, FeedSnapshot, PhotoRecord, StreamHello } from "@/lib/photos/types";

/** Photos the wall keeps in memory: the newest overall, plus the newest few of each drone */
const KEEP_NEWEST = 300;
const KEEP_PER_DRONE = 24;

/** While the push stream is down, ask for new photos this often */
const POLL_MS = 3_000;
/** While it is up, still cross-check now and then in case an event was lost */
const RECHECK_MS = 30_000;
/** The stream pings every 10 s; this much silence means the connection is dead even if the browser has not noticed */
const STREAM_SILENCE_MS = 25_000;
/** No successful contact for this long → the wall says so instead of looking merely quiet */
const OFFLINE_AFTER_MS = 12_000;
/** A request to the station that takes longer than this has failed */
const FETCH_TIMEOUT_MS = 8_000;

/**
 * live       push stream open — photos appear the moment they are stored
 * polling    stream unavailable, falling back to asking every few seconds
 * connecting first contact, or re-establishing after a drop
 * offline    the ground station cannot be reached; what is on screen may be out of date
 */
export type LinkState = "connecting" | "live" | "polling" | "offline";

export interface PhotoFeed {
  /** False until the first answer from the ground station has been applied */
  loaded: boolean;
  /** Newest capture first */
  photos: PhotoRecord[];
  /** One entry per tile, in display order */
  drones: DroneSummary[];
  totalPhotos: number;
  rosterConfigured: boolean;
  /** The photo that reached this wall most recently, and when (browser clock) */
  lastArrival: { id: string; droneKey: string; at: number } | null;
  /** Add to `Date.now()` to get the ground station's clock */
  clockOffsetMs: number;
  link: LinkState;
  /** Set when the station answers but cannot serve photos, e.g. its data directory is unusable */
  error: string | null;
}

interface State extends Omit<PhotoFeed, "link"> {
  bootId: string | null;
  lastSeq: number;
}

type Action =
  | { type: "snapshot"; snap: FeedSnapshot; at: number }
  | { type: "arrival"; event: ArrivalEvent; at: number }
  | { type: "clock"; serverTime: number; at: number }
  | { type: "error"; message: string };

const INITIAL: State = {
  loaded: false,
  photos: [],
  drones: [],
  totalPhotos: 0,
  rosterConfigured: false,
  lastArrival: null,
  clockOffsetMs: 0,
  error: null,
  bootId: null,
  lastSeq: 0,
};

function newestFirst(a: PhotoRecord, b: PhotoRecord): number {
  return b.capturedAt - a.capturedAt || b.seq - a.seq;
}

/** Union by id, newest capture first, trimmed to what the wall keeps. */
function combine(...lists: PhotoRecord[][]): PhotoRecord[] {
  const byId = new Map<string, PhotoRecord>();
  for (const list of lists) for (const p of list) byId.set(p.id, p);
  const sorted = [...byId.values()].sort(newestFirst);
  if (sorted.length <= KEEP_NEWEST) return sorted;
  const perDrone = new Map<string, number>();
  return sorted.filter((p, i) => {
    const key = droneKey(p.droneId, p.systemId);
    const n = perDrone.get(key) ?? 0;
    perDrone.set(key, n + 1);
    return i < KEEP_NEWEST || n < KEEP_PER_DRONE;
  });
}

function latestArrival(photos: PhotoRecord[], at: number): State["lastArrival"] {
  const last = photos.reduce<PhotoRecord | null>((m, p) => (!m || p.seq > m.seq ? p : m), null);
  return last ? { id: last.id, droneKey: droneKey(last.droneId, last.systemId), at } : null;
}

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "clock":
      return { ...state, clockOffsetMs: action.serverTime - action.at };

    case "error":
      return { ...state, error: action.message };

    case "arrival": {
      const { event } = action;
      if (event.lastSeq <= state.lastSeq && state.photos.some((p) => p.id === event.photo.id)) return state;
      return {
        ...state,
        error: null,
        photos: combine(state.photos, [event.photo]),
        drones: event.lastSeq >= state.lastSeq ? event.drones : state.drones,
        totalPhotos: Math.max(state.totalPhotos, event.totalPhotos),
        lastSeq: Math.max(state.lastSeq, event.lastSeq),
        lastArrival: latestArrival([event.photo], action.at),
      };
    }

    case "snapshot": {
      const { snap } = action;
      const sameBoot = state.bootId === snap.bootId;
      const clockOffsetMs = snap.serverTime - action.at;
      if (!snap.reset) {
        // A delta only makes sense against the boot it was asked for.
        if (!sameBoot) return state;
        const known = new Set(state.photos.map((p) => p.id));
        const fresh = snap.photos.filter((p) => !known.has(p.id));
        const ahead = snap.lastSeq >= state.lastSeq;
        return {
          ...state,
          loaded: true,
          error: null,
          clockOffsetMs,
          photos: fresh.length ? combine(state.photos, fresh) : state.photos,
          drones: ahead ? snap.drones : state.drones,
          totalPhotos: ahead ? snap.totalPhotos : state.totalPhotos,
          rosterConfigured: snap.rosterConfigured,
          lastSeq: Math.max(state.lastSeq, snap.lastSeq),
          lastArrival: fresh.length ? latestArrival(fresh, action.at) : state.lastArrival,
        };
      }
      // A full snapshot replaces what we hold — except photos pushed to us after it was taken.
      const pushedSince = sameBoot ? state.photos.filter((p) => p.seq > snap.lastSeq) : [];
      const behind = sameBoot && state.lastSeq > snap.lastSeq;
      return {
        ...state,
        loaded: true,
        error: null,
        clockOffsetMs,
        bootId: snap.bootId,
        photos: combine(snap.photos, pushedSince),
        drones: behind ? state.drones : snap.drones,
        totalPhotos: behind ? state.totalPhotos : snap.totalPhotos,
        rosterConfigured: snap.rosterConfigured,
        lastSeq: behind ? state.lastSeq : snap.lastSeq,
        lastArrival: sameBoot ? state.lastArrival : null,
      };
    }
  }
}

/**
 * The wall's live view of the ground station's photo store.
 *
 * Photos are pushed over server-sent events (`/api/events`). Every (re)connect is
 * followed by a fetch of `/api/photos`, so nothing stored while the wall was away
 * is missed; if the stream cannot be kept open the wall polls instead. Duplicates
 * cannot appear: the station stores each photoId once, and the list is keyed by id.
 */
export function usePhotoFeed(): PhotoFeed {
  const [state, dispatch] = useReducer(reduce, INITIAL);
  const [link, setLink] = useState<LinkState>("connecting");

  useEffect(() => {
    let disposed = false;
    let source: EventSource | null = null;
    let streamOpen = false;
    let lastStreamMessage = 0;
    let lastContact = 0;
    let lastSync = 0;
    /** Requests to the station that failed in a row */
    let failedSyncs = 0;
    let syncing = false;
    /** A sync asked for while one was already running: `true` = full, `false` = delta, `null` = none */
    let queued: boolean | null = null;
    /** What to ask the station for next: everything, or only what arrived after `lastSeq` of this boot */
    const cursor: { bootId: string | null; lastSeq: number } = { bootId: null, lastSeq: 0 };

    const contact = () => {
      lastContact = Date.now();
    };

    const closeStream = () => {
      source?.close();
      source = null;
      streamOpen = false;
    };

    const sync = async (full: boolean) => {
      if (disposed) return;
      if (syncing) {
        // Never drop a request: the answer in flight may predate the event that triggered this one.
        queued = queued === true || full;
        return;
      }
      syncing = true;
      try {
        const delta = !full && cursor.bootId !== null;
        const url = delta ? `/api/photos?boot=${encodeURIComponent(cursor.bootId!)}&after=${cursor.lastSeq}` : "/api/photos";
        const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (disposed) return;
        failedSyncs = 0;
        if (!res.ok) {
          contact();
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          dispatch({ type: "error", message: body?.message ?? `HTTP ${res.status}` });
          return;
        }
        const snap = (await res.json()) as FeedSnapshot;
        if (disposed) return;
        contact();
        lastSync = Date.now();
        cursor.lastSeq = snap.bootId === cursor.bootId ? Math.max(cursor.lastSeq, snap.lastSeq) : snap.lastSeq;
        cursor.bootId = snap.bootId;
        dispatch({ type: "snapshot", snap, at: Date.now() });
        if (!streamOpen) setLink("polling");
      } catch {
        // Network failure: the watchdog below decides when that counts as offline. A stream that
        // still delivers while requests keep failing belongs to a station that is going away
        // (it has stopped listening but not yet exited) — drop it rather than trust its pings.
        failedSyncs += 1;
        if (streamOpen && failedSyncs >= 2 && !disposed) {
          closeStream();
          setLink("connecting");
        }
      } finally {
        syncing = false;
        if (queued !== null && !disposed) {
          const again = queued;
          queued = null;
          void sync(again);
        }
      }
    };

    const openStream = () => {
      if (disposed || typeof EventSource === "undefined") return;
      closeStream();
      const es = new EventSource("/api/events");
      source = es;
      const heard = () => {
        lastStreamMessage = Date.now();
        contact();
      };
      es.addEventListener("hello", (e) => {
        if (source !== es) return;
        heard();
        streamOpen = true;
        setLink("live");
        const hello = JSON.parse((e as MessageEvent<string>).data) as StreamHello;
        dispatch({ type: "clock", serverTime: hello.serverTime, at: Date.now() });
        // Subscribed from here on; fetch whatever was stored before that.
        void sync(hello.bootId !== cursor.bootId);
      });
      es.addEventListener("photo", (e) => {
        if (source !== es) return;
        heard();
        const event = JSON.parse((e as MessageEvent<string>).data) as ArrivalEvent;
        cursor.lastSeq = Math.max(cursor.lastSeq, event.lastSeq);
        dispatch({ type: "arrival", event, at: Date.now() });
      });
      es.addEventListener("ping", (e) => {
        if (source !== es) return;
        heard();
        const { serverTime } = JSON.parse((e as MessageEvent<string>).data) as { serverTime: number };
        dispatch({ type: "clock", serverTime, at: Date.now() });
      });
      es.onerror = () => {
        if (source !== es) return;
        // The browser retries by itself unless the stream was refused outright (readyState CLOSED).
        streamOpen = false;
        setLink((prev) => (prev === "live" ? "connecting" : prev));
      };
    };

    const tick = () => {
      if (disposed) return;
      const now = Date.now();
      const silent = streamOpen && now - lastStreamMessage > STREAM_SILENCE_MS;
      if (!source || source.readyState === EventSource.CLOSED || silent) openStream();
      if (!streamOpen || failedSyncs > 0 || now - lastSync > RECHECK_MS) void sync(false);
      if (lastContact && now - lastContact > OFFLINE_AFTER_MS) setLink("offline");
      else if (!lastContact && now - started > OFFLINE_AFTER_MS) setLink("offline");
    };

    const started = Date.now();
    openStream();
    void sync(true);
    const timer = setInterval(tick, POLL_MS);
    return () => {
      disposed = true;
      clearInterval(timer);
      closeStream();
    };
  }, []);

  return {
    loaded: state.loaded,
    photos: state.photos,
    drones: state.drones,
    totalPhotos: state.totalPhotos,
    rosterConfigured: state.rosterConfigured,
    lastArrival: state.lastArrival,
    clockOffsetMs: state.clockOffsetMs,
    link,
    error: state.error,
  };
}
