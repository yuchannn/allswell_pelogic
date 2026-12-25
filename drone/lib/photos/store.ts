/**
 * Disk-backed photo store of the ground station. Server only.
 *
 *   <dataDir>/store.json                      what this directory holds: live photos or demo samples
 *   <dataDir>/photos/<UTC date>/<name>.jpg    the JPEG exactly as uploaded
 *   <dataDir>/photos/<UTC date>/<name>.json   its metadata
 *
 * `<name>` is `<capture time>_<callsign>_sys<id>_<key>` so a mission folder can be
 * browsed and copied off the station with an ordinary file manager.
 *
 * The files are the source of truth. The in-memory index is rebuilt from them at
 * start-up, so photos survive a restart; one `next start` process owns a data
 * directory at a time.
 */
import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { loadConfig, type WallConfig } from "./config";
import type { UploadFields } from "./contract";
import { droneKey, normalizeCallsign } from "./identity";
import type { ArrivalEvent, DroneSummary, FeedSnapshot, PhotoRecord } from "./types";

const META_VERSION = 1;
/** Never fill the disk to the brim: the OS and the thumbnail cache need room too. */
const DISK_RESERVE_BYTES = 200 * 1024 * 1024;
const LOG = "[ground-station]";

/** Metadata file written next to each JPEG. Mirrors the upload contract field for field. */
interface MetaFile {
  v: number;
  photoId: string;
  droneId: string;
  systemId: number;
  capturedAt: number;
  receivedAt: number;
  lat: number | null;
  lon: number | null;
  altM: number | null;
  headingDeg: number | null;
  width: number | null;
  height: number | null;
  bytes: number;
  sha256: string;
  /** File name of the JPEG, in the same directory */
  file: string;
}

interface StoredPhoto {
  record: PhotoRecord;
  sha256: string;
  jpegPath: string;
}

interface DroneAggregate {
  callsign: string;
  systemId: number;
  /** Newest first by capture time */
  photos: StoredPhoto[];
  lastReceivedAt: number;
}

export type IngestResult =
  | { status: "created"; photo: PhotoRecord }
  | { status: "duplicate"; photo: PhotoRecord }
  /** Same photoId, different bytes: not a retry of the stored photo */
  | { status: "conflict"; existing: PhotoRecord };

/** The data directory cannot be used at all (missing permissions, or it holds the other kind of data). */
export class StoreUnavailableError extends Error {
  override name = "StoreUnavailableError";
}

export class StorageFullError extends Error {
  override name = "StorageFullError";
}

export function photoKey(photoId: string): string {
  return createHash("sha256").update(photoId, "utf8").digest("hex");
}

export function isPhotoKey(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

/** Newest capture first; photos sharing a capture time keep their arrival order, latest arrival first. */
function newestFirst(a: StoredPhoto, b: StoredPhoto): number {
  return b.record.capturedAt - a.record.capturedAt || b.record.seq - a.record.seq;
}

function insertSorted(list: StoredPhoto[], item: StoredPhoto): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (newestFirst(list[mid], item) <= 0) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, item);
}

function fileBase(fields: UploadFields, id: string): string {
  const stamp = new Date(fields.capturedAt).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const drone =
    normalizeCallsign(fields.droneId)
      .replace(/[^A-Z0-9._-]+/g, "_")
      .slice(0, 32) || "DRONE";
  return `${stamp}_${drone}_sys${fields.systemId}_${id.slice(0, 12)}`;
}

/** Write via a temporary file, flush it, then rename: a crash or power cut never leaves a half-written file under the final name. */
async function writeFileDurably(file: string, data: Buffer | string): Promise<void> {
  const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    const handle = await fs.open(tmp, "wx");
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/** Flush the directory entry itself. Not possible on every platform (Windows), and not fatal when it is not. */
async function syncDir(dir: string): Promise<void> {
  try {
    const handle = await fs.open(dir, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // best effort
  }
}

function isFiniteOrNull(v: unknown): v is number | null {
  return v === null || (typeof v === "number" && Number.isFinite(v));
}

function parseMeta(text: string): MetaFile | null {
  let m: Partial<MetaFile>;
  try {
    m = JSON.parse(text) as Partial<MetaFile>;
  } catch {
    return null;
  }
  if (typeof m !== "object" || m === null) return null;
  const ok =
    m.v === META_VERSION &&
    typeof m.photoId === "string" &&
    m.photoId !== "" &&
    typeof m.droneId === "string" &&
    m.droneId !== "" &&
    Number.isInteger(m.systemId) &&
    Number.isFinite(m.capturedAt) &&
    Number.isFinite(m.receivedAt) &&
    isFiniteOrNull(m.lat) &&
    isFiniteOrNull(m.lon) &&
    isFiniteOrNull(m.altM) &&
    isFiniteOrNull(m.headingDeg) &&
    isFiniteOrNull(m.width) &&
    isFiniteOrNull(m.height) &&
    Number.isInteger(m.bytes) &&
    typeof m.sha256 === "string" &&
    typeof m.file === "string" &&
    // the JPEG must sit next to its metadata
    m.file === path.basename(m.file);
  return ok ? (m as MetaFile) : null;
}

export class PhotoStore {
  readonly bootId = randomUUID();
  readonly startedAt = Date.now();
  readonly counters = { accepted: 0, duplicates: 0, rejected: 0 };
  lastRejection: { at: number; reason: string } | null = null;

  private readonly photosDir: string;
  private readonly byId = new Map<string, StoredPhoto>();
  /** Arrival order: `bySeq[i].record.seq === i + 1` */
  private readonly bySeq: StoredPhoto[] = [];
  /** Newest first by capture time */
  private readonly byCapture: StoredPhoto[] = [];
  private readonly byDrone = new Map<string, DroneAggregate>();
  /** Uploads being written right now, by storage key — a retry that overlaps its first attempt waits here */
  private readonly inFlight = new Map<string, Promise<PhotoRecord>>();
  private readonly listeners = new Set<(event: ArrivalEvent) => void>();

  private constructor(readonly config: WallConfig) {
    this.photosDir = path.join(config.dataDir, "photos");
  }

  static async open(config: WallConfig): Promise<PhotoStore> {
    const store = new PhotoStore(config);
    try {
      await fs.mkdir(store.photosDir, { recursive: true });
      await store.claimDirectory();
      await store.load();
    } catch (err) {
      if (err instanceof StoreUnavailableError) throw err;
      throw new StoreUnavailableError(`Cannot use photo store at ${config.dataDir}: ${err instanceof Error ? err.message : String(err)}`);
    }
    console.log(`${LOG} photo store ${config.dataDir} — ${store.byId.size} photo(s), ${config.demo ? "DEMO samples" : "live"}`);
    for (const w of config.warnings) console.warn(`${LOG} ${w}`);
    return store;
  }

  /**
   * A data directory holds either live photos or demo samples, never both. The
   * marker is written on first use and checked on every start, so a demo station
   * cannot write into the live store and the live wall cannot serve demo samples.
   */
  private async claimDirectory(): Promise<void> {
    const kind = this.config.demo ? "demo" : "live";
    const marker = path.join(this.config.dataDir, "store.json");
    let existing: string | null = null;
    try {
      existing = await fs.readFile(marker, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    if (existing !== null) {
      let found: unknown;
      try {
        found = (JSON.parse(existing) as { kind?: unknown }).kind;
      } catch {
        found = undefined;
      }
      if (found !== "live" && found !== "demo") {
        throw new StoreUnavailableError(`${marker} is unreadable. It should contain {"kind": "live"} or {"kind": "demo"}; it decides which kind of station may use this directory.`);
      }
      if (found !== kind) {
        throw new StoreUnavailableError(
          kind === "demo"
            ? `${this.config.dataDir} holds live photos; a demo station (WALL_DEMO=1) will not write into it. Point WALL_DATA_DIR at a separate directory.`
            : `${this.config.dataDir} holds demo samples; the live wall will not show them. Point WALL_DATA_DIR at the live photo directory, or start with WALL_DEMO=1.`,
        );
      }
      return;
    }
    // Unmarked directory that already has photos in it: it predates the marker, so it is live data.
    if (kind === "demo" && (await fs.readdir(this.photosDir)).length > 0) {
      throw new StoreUnavailableError(
        `${this.config.dataDir} already holds photos that are not demo samples; a demo station (WALL_DEMO=1) will not write into it. Point WALL_DATA_DIR at a separate directory.`,
      );
    }
    await writeFileDurably(marker, `${JSON.stringify({ kind, createdAt: new Date().toISOString() }, null, 2)}\n`);
  }

  private async load(): Promise<void> {
    const loaded: { meta: MetaFile; jpegPath: string }[] = [];
    let skipped = 0;
    for (const day of await fs.readdir(this.photosDir, { withFileTypes: true })) {
      if (!day.isDirectory()) continue;
      const dir = path.join(this.photosDir, day.name);
      for (const name of await fs.readdir(dir)) {
        if (name.endsWith(".tmp")) {
          // left behind by a write that was interrupted before its rename
          await fs.rm(path.join(dir, name), { force: true }).catch(() => {});
          continue;
        }
        if (!name.endsWith(".json")) continue;
        const meta = parseMeta(await fs.readFile(path.join(dir, name), "utf8").catch(() => ""));
        const jpegPath = meta ? path.join(dir, meta.file) : "";
        const size = meta ? await fs.stat(jpegPath).then((s) => s.size, () => -1) : -1;
        if (!meta || size !== meta.bytes) {
          skipped += 1;
          console.warn(`${LOG} skipped ${path.join(dir, name)}: ${meta ? "its JPEG is missing or incomplete" : "unreadable metadata"}`);
          continue;
        }
        loaded.push({ meta, jpegPath });
      }
    }
    // Rebuild arrival order. `seq` itself is not stored: it only has to be consistent within one run.
    loaded.sort((a, b) => a.meta.receivedAt - b.meta.receivedAt || a.meta.photoId.localeCompare(b.meta.photoId));
    for (const { meta, jpegPath } of loaded) {
      const id = photoKey(meta.photoId);
      if (this.byId.has(id)) {
        skipped += 1;
        console.warn(`${LOG} skipped ${jpegPath}: photoId ${JSON.stringify(meta.photoId)} is already stored`);
        continue;
      }
      this.add({
        record: {
          id,
          photoId: meta.photoId,
          droneId: meta.droneId,
          systemId: meta.systemId,
          capturedAt: meta.capturedAt,
          receivedAt: meta.receivedAt,
          seq: this.bySeq.length + 1,
          position: meta.lat !== null && meta.lon !== null ? { lat: meta.lat, lon: meta.lon } : null,
          altM: meta.altM,
          headingDeg: meta.headingDeg,
          width: meta.width,
          height: meta.height,
          bytes: meta.bytes,
        },
        sha256: meta.sha256,
        jpegPath,
      });
    }
    if (skipped) console.warn(`${LOG} ${skipped} stored file(s) could not be loaded and are not shown`);
  }

  private add(photo: StoredPhoto): void {
    const { record } = photo;
    this.byId.set(record.id, photo);
    this.bySeq.push(photo);
    insertSorted(this.byCapture, photo);
    const key = droneKey(record.droneId, record.systemId);
    let agg = this.byDrone.get(key);
    if (!agg) {
      agg = { callsign: normalizeCallsign(record.droneId), systemId: record.systemId, photos: [], lastReceivedAt: 0 };
      this.byDrone.set(key, agg);
    }
    insertSorted(agg.photos, photo);
    agg.lastReceivedAt = Math.max(agg.lastReceivedAt, record.receivedAt);
  }

  get lastSeq(): number {
    return this.bySeq.length;
  }

  get totalPhotos(): number {
    return this.byId.size;
  }

  /**
   * Store one upload. Idempotent on `photoId`: a retry of a photo that is already
   * stored (or is being stored right now) returns the first copy and changes nothing.
   */
  async ingest(fields: UploadFields, bytes: Buffer): Promise<IngestResult> {
    const id = photoKey(fields.photoId);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    for (;;) {
      const existing = this.byId.get(id);
      if (existing) {
        if (existing.sha256 !== sha256) return { status: "conflict", existing: existing.record };
        this.counters.duplicates += 1;
        return { status: "duplicate", photo: existing.record };
      }
      const running = this.inFlight.get(id);
      if (!running) break;
      // An overlapping attempt for the same photoId: wait for it, then judge against its outcome.
      await running.catch(() => {});
    }
    const work = this.write(id, sha256, fields, bytes);
    this.inFlight.set(id, work);
    try {
      return { status: "created", photo: await work };
    } finally {
      this.inFlight.delete(id);
    }
  }

  private async write(id: string, sha256: string, fields: UploadFields, bytes: Buffer): Promise<PhotoRecord> {
    const disk = await this.diskSpace();
    if (disk && disk.freeBytes < bytes.length + DISK_RESERVE_BYTES) {
      throw new StorageFullError(`Only ${Math.floor(disk.freeBytes / 1024 / 1024)} MB free at ${this.config.dataDir}`);
    }

    const receivedAt = Date.now();
    const dir = path.join(this.photosDir, new Date(fields.capturedAt).toISOString().slice(0, 10));
    const base = fileBase(fields, id);
    const jpegPath = path.join(dir, `${base}.jpg`);
    const meta: MetaFile = {
      v: META_VERSION,
      photoId: fields.photoId,
      droneId: fields.droneId,
      systemId: fields.systemId,
      capturedAt: fields.capturedAt,
      receivedAt,
      lat: fields.position?.lat ?? null,
      lon: fields.position?.lon ?? null,
      altM: fields.altM,
      headingDeg: fields.headingDeg,
      width: fields.width,
      height: fields.height,
      bytes: bytes.length,
      sha256,
      file: `${base}.jpg`,
    };
    try {
      await fs.mkdir(dir, { recursive: true });
      await writeFileDurably(jpegPath, bytes);
      // The metadata file is the commit point: a JPEG without one is ignored at start-up.
      await writeFileDurably(path.join(dir, `${base}.json`), `${JSON.stringify(meta, null, 2)}\n`);
      await syncDir(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOSPC") throw new StorageFullError(`Disk full at ${this.config.dataDir}`);
      throw err;
    }

    // From here on nothing awaits, so the index, the sequence number and the announcement stay in step.
    const record: PhotoRecord = {
      id,
      photoId: fields.photoId,
      droneId: fields.droneId,
      systemId: fields.systemId,
      capturedAt: fields.capturedAt,
      receivedAt,
      seq: this.bySeq.length + 1,
      position: fields.position,
      altM: fields.altM,
      headingDeg: fields.headingDeg,
      width: fields.width,
      height: fields.height,
      bytes: bytes.length,
    };
    this.add({ record, sha256, jpegPath });
    this.counters.accepted += 1;
    const event: ArrivalEvent = { photo: record, drones: this.drones(), totalPhotos: this.totalPhotos, lastSeq: this.lastSeq };
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error(`${LOG} a feed subscriber failed`, err);
      }
    }
    return record;
  }

  noteRejection(reason: string): void {
    this.counters.rejected += 1;
    this.lastRejection = { at: Date.now(), reason };
    console.warn(`${LOG} upload rejected: ${reason}`);
  }

  subscribe(listener: (event: ArrivalEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  image(id: string): { path: string; bytes: number; sha256: string } | null {
    const photo = this.byId.get(id);
    return photo ? { path: photo.jpegPath, bytes: photo.record.bytes, sha256: photo.sha256 } : null;
  }

  /** Tiles in display order: the roster as configured, then any other aircraft that has uploaded. */
  drones(): DroneSummary[] {
    const tiles = new Map<string, { callsign: string; systemId: number; listed: boolean }>();
    for (const r of this.config.roster) tiles.set(droneKey(r.callsign, r.systemId), { ...r, listed: true });
    const unlisted = [...this.byDrone.entries()]
      .filter(([key]) => !tiles.has(key))
      .sort(([, a], [, b]) => a.callsign.localeCompare(b.callsign) || a.systemId - b.systemId);
    for (const [key, agg] of unlisted) tiles.set(key, { callsign: agg.callsign, systemId: agg.systemId, listed: false });

    const all = [...tiles.values()];
    return [...tiles.entries()].map(([key, tile]) => {
      const agg = this.byDrone.get(key);
      return {
        key,
        callsign: tile.callsign,
        systemId: tile.systemId,
        listed: tile.listed,
        photoCount: agg?.photos.length ?? 0,
        latest: agg?.photos[0]?.record ?? null,
        lastReceivedAt: agg?.lastReceivedAt ?? null,
        otherSystemIds: all
          .filter((t) => t.callsign === tile.callsign && t.systemId !== tile.systemId)
          .map((t) => t.systemId)
          .sort((a, b) => a - b),
        otherCallsigns: all
          .filter((t) => t.systemId === tile.systemId && t.callsign !== tile.callsign)
          .map((t) => t.callsign)
          .sort(),
      };
    });
  }

  /** The newest photos overall plus the newest few of every drone, so a quiet drone's tile is never empty. */
  snapshot(limit: number, perDrone: number): FeedSnapshot {
    const picked = new Set<StoredPhoto>(this.byCapture.slice(0, limit));
    for (const agg of this.byDrone.values()) for (const p of agg.photos.slice(0, perDrone)) picked.add(p);
    return this.envelope(
      [...picked].sort(newestFirst).map((p) => p.record),
      true,
    );
  }

  /** Photos that arrived after `seq`, in arrival order — or `null` when there are too many to send as a delta. */
  since(seq: number, limit: number): FeedSnapshot | null {
    if (seq < 0 || seq > this.bySeq.length) return null;
    const fresh = this.bySeq.slice(seq);
    if (fresh.length > limit) return null;
    return this.envelope(
      fresh.map((p) => p.record),
      false,
    );
  }

  private envelope(photos: PhotoRecord[], reset: boolean): FeedSnapshot {
    return {
      serverTime: Date.now(),
      bootId: this.bootId,
      lastSeq: this.lastSeq,
      totalPhotos: this.totalPhotos,
      rosterConfigured: this.config.roster.length > 0,
      drones: this.drones(),
      photos,
      reset,
    };
  }

  async diskSpace(): Promise<{ freeBytes: number; totalBytes: number } | null> {
    try {
      const s = await fs.statfs(this.config.dataDir);
      return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
    } catch {
      return null;
    }
  }
}

interface StoreSlot {
  opening: Promise<PhotoStore>;
  opened: boolean;
  dataDir: string;
  since: number;
}

/**
 * One store per process. It lives on `globalThis` because the route handlers are
 * bundled separately and, in development, re-evaluated on every edit — a
 * module-level variable would give each of them its own index.
 */
const globalStore = globalThis as typeof globalThis & { __allswellPhotoStore?: StoreSlot };

/** How long a request waits for a store that is still opening before it is told so */
const OPEN_PATIENCE_MS = 5_000;

/**
 * The store, opened on first use. A store that has not opened within `patienceMs`
 * — a data disk that does not answer, or a very large store still being read —
 * is reported as unavailable instead of leaving the caller waiting for ever; the
 * opening itself carries on, and later calls get the store once it is there.
 */
export function getStore(patienceMs = OPEN_PATIENCE_MS): Promise<PhotoStore> {
  let slot = globalStore.__allswellPhotoStore;
  if (!slot) {
    const config = loadConfig();
    const opened: StoreSlot = {
      opened: false,
      dataDir: config.dataDir,
      since: Date.now(),
      opening: PhotoStore.open(config).then(
        (store) => {
          opened.opened = true;
          return store;
        },
        (err: unknown) => {
          // Let the next request try again, e.g. after the data disk has been mounted.
          if (globalStore.__allswellPhotoStore === opened) globalStore.__allswellPhotoStore = undefined;
          throw err;
        },
      ),
    };
    slot = globalStore.__allswellPhotoStore = opened;
  }
  if (slot.opened) return slot.opening;

  const { opening, dataDir, since } = slot;
  return new Promise<PhotoStore>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new StoreUnavailableError(
          `The photo store at ${dataDir} has not opened after ${Math.round((Date.now() - since) / 1000)} s. ` +
            "If this does not clear by itself, check that its disk is connected and responding.",
        ),
      );
    }, patienceMs);
    opening.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
