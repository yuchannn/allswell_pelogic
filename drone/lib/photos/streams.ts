/**
 * Open push streams (`GET /api/events`), so they can be ended when the station
 * is told to stop. Server only.
 *
 * `next start` shuts down gracefully: on SIGINT/SIGTERM it stops listening and
 * then waits for every request in flight to finish. An event stream never
 * finishes by itself, so a single connected wall would keep a stopped station
 * alive indefinitely — no longer accepting uploads, yet still pinging that wall
 * as if all were well. Ending the streams lets the process exit, and lets the
 * walls notice at once that the station is gone.
 */
const registry = globalThis as typeof globalThis & { __allswellStreams?: { enders: Set<() => void>; hooked: boolean } };

function streams() {
  registry.__allswellStreams ??= { enders: new Set(), hooked: false };
  return registry.__allswellStreams;
}

/** Register a stream; returns the function that forgets it again. */
export function trackStream(end: () => void): () => void {
  const state = streams();
  if (!state.hooked) {
    state.hooked = true;
    const endAll = () => {
      for (const ender of [...state.enders]) ender();
    };
    // Added next to the framework's own handlers, which still perform the actual shutdown.
    process.once("SIGTERM", endAll);
    process.once("SIGINT", endAll);
  }
  state.enders.add(end);
  return () => {
    state.enders.delete(end);
  };
}
