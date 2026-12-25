"use client";

import { useCallback, useEffect, useState } from "react";

/** Tracks the browser Fullscreen API so a toggle button reflects reality (F11 and Esc included). */
export function useFullscreen() {
  const [active, setActive] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const sync = () => setActive(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggle = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen().catch(() => {});
  }, []);
  return { active, supported: !!document.fullscreenEnabled, toggle };
}

/** A pointer left lying on a wall display is hidden once it has been still for a few seconds. */
export function useIdlePointer(idleMs = 4000) {
  useEffect(() => {
    const root = document.documentElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      root.classList.remove("pointer-idle");
      clearTimeout(timer);
      timer = setTimeout(() => root.classList.add("pointer-idle"), idleMs);
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      root.classList.remove("pointer-idle");
    };
  }, [idleMs]);
}

/**
 * Keeps the display from dimming or sleeping while the wall is showing. Browsers
 * only offer this on https or localhost, so a TV driven over plain http from
 * another machine still needs its own sleep timer turned off.
 */
export function useScreenWakeLock() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = async () => {
      if (disposed || document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (disposed) void lock.release().catch(() => {});
      } catch {
        // refused (battery saver, permissions policy): nothing to do
      }
    };
    // The lock is dropped whenever the page is hidden; take it again when it comes back.
    document.addEventListener("visibilitychange", acquire);
    void acquire();
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release().catch(() => {});
    };
  }, []);
}
