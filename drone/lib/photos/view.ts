/** Small derivations the wall's components share. Browser-safe. */
import { AGE } from "../age";
import type { PhotoRecord, StationStatus } from "./types";

/**
 * True when the phone says the photo was taken noticeably *after* the ground
 * station received it: the two clocks disagree, so this photo's age and downlink
 * time cannot be trusted and are flagged instead of shown as fact.
 */
export function clockAhead(photo: PhotoRecord): boolean {
  return photo.capturedAt - photo.receivedAt > AGE.clockSkewMs;
}

/** Reached the ground station recently enough to carry the NEW tag. */
export function isNewArrival(photo: PhotoRecord, now: number): boolean {
  return now - photo.receivedAt < AGE.newTagMs;
}

/** The address a phone would upload to, for every network this ground station is on. */
export function uploadUrls(station: StationStatus | null): string[] {
  if (!station) return [];
  const port = station.port ? `:${station.port}` : "";
  return station.addresses.map((a) => `http://${a.address}${port}${station.uploadPath}`);
}
