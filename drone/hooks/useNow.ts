"use client";

import { useEffect, useState } from "react";

/**
 * The ground station's clock, re-rendered every `intervalMs`. Ages on the wall are
 * measured against this rather than the browser's own clock, so a TV whose clock
 * is wrong still shows the right "3 min ago".
 */
export function useNow(clockOffsetMs: number, intervalMs = 1000): number {
  const [browserNow, setBrowserNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setBrowserNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return browserNow + clockOffsetMs;
}
