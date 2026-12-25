/**
 * Which tile a photo belongs to.
 *
 * A tile is one (callsign, MAVLink system id) pair. Both must match: two phones
 * left on the same callsign but flying in different aircraft, or one system id
 * reported under two callsigns, stay on separate tiles and are flagged, instead
 * of being silently merged into one drone's feed.
 */

export interface RosterEntry {
  callsign: string;
  systemId: number;
}

/** Callsigns compare case-insensitively and ignore stray whitespace; they are displayed upper-case. */
export function normalizeCallsign(droneId: string): string {
  return droneId.trim().replace(/\s+/g, " ").toUpperCase();
}

export function droneKey(droneId: string, systemId: number): string {
  return `${normalizeCallsign(droneId)}#${systemId}`;
}

export const SYSTEM_ID_MIN = 0;
export const SYSTEM_ID_MAX = 255;

/**
 * Parse the `WALL_DRONES` roster: comma-separated `CALLSIGN:SYSID` pairs, e.g.
 * `ALW-01:1,ALW-02:2`. Malformed or repeated entries are reported, not guessed at.
 */
export function parseRoster(raw: string | undefined): { entries: RosterEntry[]; warnings: string[] } {
  const entries: RosterEntry[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const text = part.trim();
    if (!text) continue;
    const m = /^(.+):\s*(\d{1,3})$/.exec(text);
    const systemId = m ? Number(m[2]) : NaN;
    const callsign = m ? normalizeCallsign(m[1]) : "";
    if (!m || !callsign || systemId > SYSTEM_ID_MAX) {
      warnings.push(`WALL_DRONES: ignored "${text}" — expected CALLSIGN:SYSID with a system id of 0–255, e.g. ALW-01:1`);
      continue;
    }
    const key = droneKey(callsign, systemId);
    if (seen.has(key)) {
      warnings.push(`WALL_DRONES: "${text}" is listed more than once`);
      continue;
    }
    seen.add(key);
    entries.push({ callsign, systemId });
  }
  return { entries, warnings };
}
