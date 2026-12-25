/**
 * Ground-station settings, read from the environment when the server starts.
 *
 *   WALL_DATA_DIR       where photos and their metadata are kept   (default ./data, or ./data-demo for a demo)
 *   WALL_DRONES         roster of expected aircraft, CALLSIGN:SYSID (e.g. ALW-01:1,ALW-02:2)
 *   WALL_MAX_PHOTO_MB   largest JPEG accepted                      (default 32)
 *   WALL_DEMO           1 = demo station: sample photos only, kept apart from the live store
 *
 * The bind address and port are not settings of this module — they are the
 * `-H` / `-p` options of `next start` (see README).
 */
import path from "node:path";
import { parseRoster, type RosterEntry } from "./identity";

export interface WallConfig {
  demo: boolean;
  dataDir: string;
  roster: RosterEntry[];
  maxPhotoBytes: number;
  warnings: string[];
}

const DEFAULT_MAX_PHOTO_MB = 32;
/** The image optimizer refuses sources above 50 MB, so a larger photo could be stored but never shown. */
const HARD_MAX_PHOTO_MB = 48;

function flag(value: string | undefined): boolean {
  return /^(1|true|yes|on)$/i.test(value?.trim() ?? "");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WallConfig {
  const warnings: string[] = [];
  const demo = flag(env.WALL_DEMO);

  const dataDir = path.resolve(/* turbopackIgnore: true */ process.cwd(), env.WALL_DATA_DIR?.trim() || (demo ? "data-demo" : "data"));

  const roster = parseRoster(env.WALL_DRONES);
  warnings.push(...roster.warnings);

  let maxMb = DEFAULT_MAX_PHOTO_MB;
  const rawMax = env.WALL_MAX_PHOTO_MB?.trim();
  if (rawMax) {
    const n = Number(rawMax);
    if (Number.isFinite(n) && n > 0 && n <= HARD_MAX_PHOTO_MB) maxMb = n;
    else warnings.push(`WALL_MAX_PHOTO_MB: ignored "${rawMax}" — expected a number of megabytes up to ${HARD_MAX_PHOTO_MB}; using ${DEFAULT_MAX_PHOTO_MB}`);
  }

  return { demo, dataDir, roster: roster.entries, maxPhotoBytes: Math.round(maxMb * 1024 * 1024), warnings };
}
