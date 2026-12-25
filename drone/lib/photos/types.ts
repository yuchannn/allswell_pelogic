/**
 * Data model of the ground-station photo wall.
 *
 * Everything here is what a drone's Cortex phone actually uploaded, plus what the
 * ground station observed on receipt (when it arrived, in what order). There are
 * deliberately no classifier fields — no species, confidence, bounding box or
 * biomass — because the upload contract carries none. If a classifier is added
 * later its output belongs in a separate, optional object so that "not analysed"
 * stays distinguishable from "analysed, nothing found".
 *
 * This module is imported by both the server routes and the browser, so it must
 * stay free of Node-only imports.
 */

export interface GeoPoint {
  /** Decimal degrees, +N */
  lat: number;
  /** Decimal degrees, +E */
  lon: number;
}

export interface PhotoRecord {
  /** Storage key (SHA-256 of `photoId`, hex). Safe in URLs and file names. */
  id: string;
  /** Stable unique id assigned by the phone. Re-uploads of the same photoId are the same photo. */
  photoId: string;
  /** Callsign exactly as the phone sent it (trimmed), e.g. "ALW-01" */
  droneId: string;
  /** MAVLink system id of the aircraft the phone is flying in */
  systemId: number;
  /** Epoch ms UTC of the exposure, by the phone's clock */
  capturedAt: number;
  /** Epoch ms of first receipt, by the ground station's clock */
  receivedAt: number;
  /** Arrival order on this ground station since it started (1-based). Not stable across restarts. */
  seq: number;
  /** `null` when the upload carried no usable lat/lon — shown as unknown, never guessed */
  position: GeoPoint | null;
  altM: number | null;
  headingDeg: number | null;
  /** Pixel size as reported by the phone */
  width: number | null;
  height: number | null;
  /** Size of the stored JPEG */
  bytes: number;
}

/** One tile on the wall = one (callsign, system id) pair that is configured or has uploaded. */
export interface DroneSummary {
  /** Tile identity, see `droneKey` */
  key: string;
  callsign: string;
  systemId: number;
  /** Listed in the configured roster (`WALL_DRONES`). Always false when no roster is configured. */
  listed: boolean;
  photoCount: number;
  /** Newest photo by capture time */
  latest: PhotoRecord | null;
  lastReceivedAt: number | null;
  /** Other system ids that uploaded under this same callsign — a sign of a misconfigured phone */
  otherSystemIds: number[];
  /** Other callsigns that uploaded with this same system id */
  otherCallsigns: string[];
}

/** Response of `GET /api/photos`. */
export interface FeedSnapshot {
  serverTime: number;
  /** Changes whenever the ground-station process restarts; `seq` values are only comparable within one boot */
  bootId: string;
  lastSeq: number;
  totalPhotos: number;
  rosterConfigured: boolean;
  drones: DroneSummary[];
  /**
   * `reset: true`  → the newest photos by capture time, newest first; replaces what the client holds.
   * `reset: false` → only photos that arrived after the requested `seq`, in arrival order; merge them.
   */
  photos: PhotoRecord[];
  reset: boolean;
}

/** Payload of the `photo` server-sent event: one newly stored photo and the tiles as they stand after it. */
export interface ArrivalEvent {
  photo: PhotoRecord;
  drones: DroneSummary[];
  totalPhotos: number;
  lastSeq: number;
}

export interface StreamHello {
  serverTime: number;
  bootId: string;
  lastSeq: number;
}

export interface StationAddress {
  /** Network interface name, e.g. "eth0" */
  iface: string;
  address: string;
}

/** Response of `GET /api/status`. */
export interface StationStatus {
  serverTime: number;
  bootId: string;
  startedAt: number;
  /** True when the station was started as a demo (`WALL_DEMO=1`): everything it shows is sample data. */
  demo: boolean;
  port: number | null;
  /** Non-loopback IPv4 addresses of this machine — candidates for the phone's upload URL */
  addresses: StationAddress[];
  uploadPath: string;
  dataDir: string;
  disk: { freeBytes: number; totalBytes: number } | null;
  maxPhotoBytes: number;
  totalPhotos: number;
  /** Since this process started */
  counters: { accepted: number; duplicates: number; rejected: number };
  lastRejection: { at: number; reason: string } | null;
  rosterConfigured: boolean;
  configWarnings: string[];
}

/** Body of a successful `POST /api/photos`. */
export interface UploadAccepted {
  ok: true;
  /** True when this photoId had already been stored; nothing new was written or announced */
  duplicate: boolean;
  photo: PhotoRecord;
  /** Non-fatal problems with optional metadata, e.g. an unparsable heading that was dropped */
  warnings: string[];
}

export type UploadErrorCode =
  | "not_multipart"
  | "malformed_body"
  | "invalid_fields"
  | "not_jpeg"
  | "too_large"
  | "photo_id_conflict"
  | "storage_unavailable"
  | "storage_full";

/** Body of a rejected `POST /api/photos`. */
export interface UploadRejected {
  ok: false;
  error: UploadErrorCode;
  message: string;
  /** Per-field reasons when `error` is `invalid_fields` */
  fields?: Record<string, string>;
}
