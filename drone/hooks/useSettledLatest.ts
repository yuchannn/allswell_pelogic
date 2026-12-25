"use client";

import { useCallback, useEffect, useState } from "react";
import type { PhotoRecord } from "@/lib/photos/types";

/** A new photo that still has not loaded after this long replaces the old one anyway, so the wall never lingers on a stale frame */
const GIVE_UP_MS = 10_000;

export interface SettledLatest {
  /** The photo to present — picture and labels together */
  shown: PhotoRecord | null;
  /** A newer photo whose picture is still loading behind the scenes, if any */
  pending: PhotoRecord | null;
  /** Report that a photo's picture has finished loading (or definitively failed) */
  settle: (photo: PhotoRecord) => void;
}

/**
 * Which of a drone's photos its tile should present right now.
 *
 * When a new photo arrives, the tile keeps presenting the previous one — picture,
 * capture time and position together — until the new picture has actually loaded,
 * then switches all of it at once. Without this every arrival would blank the
 * frame for a moment, or worse, put the new photo's time and position under the
 * old picture.
 */
export function useSettledLatest(latest: PhotoRecord | null): SettledLatest {
  const [settled, setSettled] = useState<PhotoRecord | null>(null);
  const [gaveUpOn, setGaveUpOn] = useState<string | null>(null);

  const settle = useCallback((photo: PhotoRecord) => setSettled((prev) => (prev?.id === photo.id ? prev : photo)), []);

  const latestId = latest?.id ?? null;
  const waiting = latest !== null && settled !== null && settled.id !== latest.id && gaveUpOn !== latest.id;
  useEffect(() => {
    if (!waiting || latestId === null) return;
    const timer = setTimeout(() => setGaveUpOn(latestId), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [waiting, latestId]);

  if (latest === null) return { shown: null, pending: null, settle };
  // Either nothing of this drone is on screen yet, or the newest photo is: present the newest.
  if (!waiting) return { shown: latest, pending: null, settle };
  return { shown: settled, pending: latest, settle };
}
