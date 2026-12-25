/**
 * The upload contract between a drone's Cortex phone and the ground station.
 *
 *   POST /api/photos   multipart/form-data
 *     image       JPEG file part
 *     photoId     stable unique id; a retry re-sends the same id
 *     droneId     callsign, e.g. ALW-01
 *     systemId    MAVLink system id, integer
 *     capturedAt  epoch milliseconds UTC
 *     lat, lon    decimal degrees
 *     altM        optional
 *     headingDeg  optional
 *     width, height  pixels
 *
 * Validation rule: an upload is refused only when the photo could not be stored,
 * de-duplicated, attributed to a drone or ordered in time — that is, when
 * `image`, `photoId`, `droneId`, `systemId` or `capturedAt` is missing or invalid.
 * Any other field that is missing or unusable never costs the photo: it is stored
 * as unknown, reported back in `warnings`, and shown on the wall as unknown.
 */
import { SYSTEM_ID_MAX, SYSTEM_ID_MIN } from "./identity";
import type { GeoPoint } from "./types";

export const UPLOAD_PATH = "/api/photos";

export const LIMITS = {
  photoIdMaxLength: 200,
  droneIdMaxLength: 64,
  /** 2000-01-01T00:00:00Z — anything earlier is almost certainly epoch *seconds* */
  capturedAtMin: 946_684_800_000,
  /** 2100-01-01T00:00:00Z */
  capturedAtMax: 4_102_444_800_000,
  altMMin: -1_000,
  altMMax: 100_000,
  pixelsMax: 100_000,
} as const;

export interface UploadFields {
  photoId: string;
  droneId: string;
  systemId: number;
  capturedAt: number;
  position: GeoPoint | null;
  altM: number | null;
  headingDeg: number | null;
  width: number | null;
  height: number | null;
}

export type ParsedUpload =
  | { ok: true; fields: UploadFields; warnings: string[] }
  | { ok: false; errors: Record<string, string> };

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Plain decimal notation only: no hex, no exponent-only forms, no locale commas. */
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

function parseNumber(text: string | null): number | null {
  if (text === null) return null;
  const t = text.trim();
  if (!DECIMAL.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function present(text: string | null): text is string {
  return text !== null && text.trim() !== "";
}

/**
 * Validate the text fields of an upload. `get` returns the raw value of a form
 * field, or `null` when the field is absent or is a file part.
 */
export function parseUploadFields(get: (name: string) => string | null): ParsedUpload {
  const errors: Record<string, string> = {};
  const warnings: string[] = [];

  const photoIdRaw = get("photoId");
  const photoId = photoIdRaw?.trim() ?? "";
  if (!photoId) errors.photoId = "required: the stable unique id of this photo";
  else if (photoId.length > LIMITS.photoIdMaxLength) errors.photoId = `must be at most ${LIMITS.photoIdMaxLength} characters`;
  else if (CONTROL_CHARS.test(photoId)) errors.photoId = "must not contain control characters";

  const droneIdRaw = get("droneId");
  const droneId = droneIdRaw?.trim() ?? "";
  if (!droneId) errors.droneId = "required: the drone's callsign, e.g. ALW-01";
  else if (droneId.length > LIMITS.droneIdMaxLength) errors.droneId = `must be at most ${LIMITS.droneIdMaxLength} characters`;
  else if (CONTROL_CHARS.test(droneId)) errors.droneId = "must not contain control characters";

  const systemIdRaw = get("systemId");
  let systemId = NaN;
  if (!present(systemIdRaw)) errors.systemId = "required: the MAVLink system id of the aircraft (integer)";
  else if (!/^\d{1,3}$/.test(systemIdRaw.trim()) || Number(systemIdRaw.trim()) > SYSTEM_ID_MAX) {
    errors.systemId = `must be an integer from ${SYSTEM_ID_MIN} to ${SYSTEM_ID_MAX}`;
  } else systemId = Number(systemIdRaw.trim());

  const capturedAtRaw = get("capturedAt");
  let capturedAt = NaN;
  if (!present(capturedAtRaw)) errors.capturedAt = "required: capture time as epoch milliseconds UTC";
  else {
    const n = parseNumber(capturedAtRaw);
    if (n === null) errors.capturedAt = "must be a number: epoch milliseconds UTC";
    else if (n < LIMITS.capturedAtMin || n >= LIMITS.capturedAtMax) {
      errors.capturedAt =
        n > 0 && n < LIMITS.capturedAtMin / 100
          ? "must be epoch milliseconds UTC — this value looks like seconds"
          : "must be epoch milliseconds UTC between the years 2000 and 2100";
    } else capturedAt = Math.round(n);
  }

  // Position: both halves or nothing. An unusable position is stored as unknown, never as 0,0.
  const latRaw = get("lat");
  const lonRaw = get("lon");
  let position: GeoPoint | null = null;
  if (!present(latRaw) || !present(lonRaw)) {
    warnings.push("lat/lon missing: position stored as unknown");
  } else {
    const lat = parseNumber(latRaw);
    const lon = parseNumber(lonRaw);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      warnings.push("lat/lon not valid decimal degrees (lat −90…90, lon −180…180): position stored as unknown");
    } else position = { lat, lon };
  }

  let altM: number | null = null;
  const altRaw = get("altM");
  if (present(altRaw)) {
    const n = parseNumber(altRaw);
    if (n === null || n < LIMITS.altMMin || n > LIMITS.altMMax) warnings.push("altM not a plausible altitude in metres: ignored");
    else altM = n;
  }

  let headingDeg: number | null = null;
  const hdgRaw = get("headingDeg");
  if (present(hdgRaw)) {
    const n = parseNumber(hdgRaw);
    if (n === null || n < -360 || n > 720) warnings.push("headingDeg not a valid heading in degrees: ignored");
    else headingDeg = ((n % 360) + 360) % 360;
  }

  const pixels = (name: "width" | "height"): number | null => {
    const raw = get(name);
    if (!present(raw)) {
      warnings.push(`${name} missing: stored as unknown`);
      return null;
    }
    const n = parseNumber(raw);
    if (n === null || !Number.isInteger(n) || n < 1 || n > LIMITS.pixelsMax) {
      warnings.push(`${name} not a positive integer pixel count: stored as unknown`);
      return null;
    }
    return n;
  };
  const width = pixels("width");
  const height = pixels("height");

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, fields: { photoId, droneId, systemId, capturedAt, position, altM, headingDeg, width, height }, warnings };
}

/** Every JPEG starts with the SOI marker followed by another marker. */
export function looksLikeJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
