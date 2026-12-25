export type AgeBucket = "fresh" | "recent" | "aging" | "stale";

export const AGE = {
  freshMs: 10 * 60_000,
  recentMs: 30 * 60_000,
  staleMs: 90 * 60_000,
  /** A photo that reached the ground station less than this long ago carries the NEW tag */
  newTagMs: 3 * 60_000,
  /** …and for its first moments its tile border pulses, so an arrival is visible from across the room */
  arrivalFlashMs: 12_000,
  /**
   * A capture time this far *after* the moment the photo was received means the
   * phone's clock and the ground station's disagree; ages from that phone cannot be trusted.
   */
  clockSkewMs: 5_000,
} as const;

export function ageBucket(ageMs: number): AgeBucket {
  if (ageMs < AGE.freshMs) return "fresh";
  if (ageMs < AGE.recentMs) return "recent";
  if (ageMs < AGE.staleMs) return "aging";
  return "stale";
}

/** Theme colour for an age readout: green while fresh, fading to dim as the photo goes stale. */
export function ageColor(ageMs: number): string {
  const b = ageBucket(ageMs);
  return b === "fresh" ? "var(--color-ok)" : b === "recent" ? "var(--color-text)" : b === "aging" ? "var(--color-warn)" : "var(--color-dim)";
}
