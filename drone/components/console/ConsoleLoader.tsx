"use client";

import dynamic from "next/dynamic";
import { DeltaMark } from "./Logo";

/**
 * The wall is client-only by nature: it holds a live connection to the ground
 * station, measures the screen to scale itself, and keeps its settings in the
 * browser. Skipping SSR avoids a hydration mismatch and lets state initialise lazily.
 */
const Console = dynamic(() => import("./Console").then((m) => m.Console), {
  ssr: false,
  loading: () => <Connecting />,
});

export function ConsoleLoader() {
  return <Console />;
}

function Connecting() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-bg">
      <DeltaMark className="h-10 w-10 opacity-80" />
      <div className="readout text-xs tracking-wider text-muted">正在連線至地面站… · Connecting to ground station…</div>
    </div>
  );
}
