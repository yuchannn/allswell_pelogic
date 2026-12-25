"use client";

import { useCallback, useEffect, useState } from "react";
import type { Locale } from "@/lib/format";

/** `grid` = every drone at equal size; `focus` = one large frame + a strip of the others. */
export type Layout = "grid" | "focus";

export interface WallSettings {
  locale: Locale;
  layout: Layout;
  /** In focus layout, the large frame follows whichever drone delivered a photo last */
  followNewest: boolean;
  /** Fleet and sightings panels beside the frames; off leaves the whole screen to the photos */
  panels: boolean;
  /** Size of everything on screen relative to the design size; `null` = fit the screen automatically */
  scale: number | null;
}

export const DEFAULT_SETTINGS: WallSettings = { locale: "zh-TW", layout: "grid", followNewest: true, panels: true, scale: null };

export const SCALE_MIN = 0.75;
export const SCALE_MAX = 4;
export const SCALE_STEP = 0.1;

const STORAGE_KEY = "allswell.wall.settings.v1";

function clampScale(n: number): number {
  return Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, n)) * 100) / 100;
}

function onOff(value: string | null): boolean | undefined {
  if (value === null) return undefined;
  if (/^(1|true|on|yes)$/i.test(value)) return true;
  if (/^(0|false|off|no)$/i.test(value)) return false;
  return undefined;
}

/** Keep only well-formed values, so a stale or hand-edited entry can never break the wall. */
function sanitize(raw: Partial<Record<keyof WallSettings, unknown>>): Partial<WallSettings> {
  const out: Partial<WallSettings> = {};
  if (raw.locale === "zh-TW" || raw.locale === "en") out.locale = raw.locale;
  if (raw.layout === "grid" || raw.layout === "focus") out.layout = raw.layout;
  if (typeof raw.followNewest === "boolean") out.followNewest = raw.followNewest;
  if (typeof raw.panels === "boolean") out.panels = raw.panels;
  if (raw.scale === null) out.scale = null;
  else if (typeof raw.scale === "number" && Number.isFinite(raw.scale)) out.scale = clampScale(raw.scale);
  return out;
}

function fromStorage(): Partial<WallSettings> {
  try {
    const text = window.localStorage.getItem(STORAGE_KEY);
    return text ? sanitize(JSON.parse(text) as Partial<Record<keyof WallSettings, unknown>>) : {};
  } catch {
    return {};
  }
}

/**
 * Settings given in the address, so a TV can be started straight into the right view:
 *   ?lang=en|zh  &layout=grid|focus  &follow=0|1  &panels=0|1  &scale=auto|1.5
 */
function fromUrl(): Partial<WallSettings> {
  const q = new URLSearchParams(window.location.search);
  const lang = q.get("lang")?.toLowerCase();
  const scale = q.get("scale")?.toLowerCase();
  return sanitize({
    locale: lang === "en" ? "en" : lang?.startsWith("zh") ? "zh-TW" : undefined,
    layout: q.get("layout") ?? undefined,
    followNewest: onOff(q.get("follow")),
    panels: onOff(q.get("panels")),
    scale: scale === "auto" ? null : scale && Number.isFinite(Number(scale)) ? Number(scale) : undefined,
  });
}

/** Display settings of this screen: defaults, overridden by what was last chosen here, overridden by the address. */
export function useWallSettings(): [WallSettings, (patch: Partial<WallSettings>) => void] {
  const [settings, setSettings] = useState<WallSettings>(() => ({ ...DEFAULT_SETTINGS, ...fromStorage(), ...fromUrl() }));

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // private mode or storage disabled: the settings simply do not persist
    }
  }, [settings]);

  const patch = useCallback((p: Partial<WallSettings>) => setSettings((s) => ({ ...s, ...sanitize(p) })), []);
  return [settings, patch];
}

/** Scale at which the 1280 × 720 design exactly fills the window — the same composition on a 720p, 1080p or 4K screen. */
export function fitScale(width: number, height: number): number {
  return clampScale(Math.max(1, Math.min(width / 1280, height / 720)));
}

export interface UiScale {
  /** Scale in effect */
  scale: number;
  /** Largest scale this window can take before the frames run out of room */
  max: number;
  /** Width of the window in rem at this scale — what the layout actually has to work with */
  widthRem: number;
}

/**
 * Applies the UI scale by sizing the root font: every dimension on the wall is in
 * `rem`, so this one number enlarges text, panels and frames together.
 */
export function useUiScale(setting: number | null): UiScale {
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const fit = fitScale(viewport.width, viewport.height);
  // Beyond twice the fitted size two frames no longer have room side by side.
  const max = clampScale(fit * 2);
  const scale = Math.min(setting ?? fit, max);
  useEffect(() => {
    document.documentElement.style.setProperty("--ui-scale", String(scale));
    return () => {
      document.documentElement.style.removeProperty("--ui-scale");
    };
  }, [scale]);
  return { scale, max, widthRem: viewport.width / (16 * scale) };
}
