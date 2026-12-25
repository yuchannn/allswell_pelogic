#!/usr/bin/env node
/**
 * Stand-in for the drones' Cortex phones: uploads sample photos to a ground
 * station exactly as the upload contract describes — multipart POST /api/photos
 * with image, photoId, droneId, systemId, capturedAt, lat, lon, altM, headingDeg,
 * width and height — and, like a phone that missed the answer, re-sends some of
 * them with the same photoId.
 *
 * Use it to develop and rehearse the wall without aircraft:
 *
 *   npm run demo                                    demo station + this script, one command
 *   npm run sample-photos -- --url http://host:3100 against a station you started yourself
 *   npm run sample-photos -- --save ./samples       only draw the frames, and print the curl command for each
 *
 * The photos it sends are drawn on the spot and say SAMPLE across the picture.
 * It refuses to send them to a live station (one not started with WALL_DEMO=1)
 * unless told to with --allow-live, because they would be stored with the real ones.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const HELP = `Upload sample photos to a ground station, as a drone's Cortex phone would.

  --url <http://host:port>   ground station to upload to            (default http://localhost:3000)
  --drones <list>            CALLSIGN:SYSID pairs, comma-separated   (default ALW-01:1,ALW-02:2)
  --count <n>                photos per drone; 0 = until Ctrl+C      (default 6)
  --interval <seconds>       time between photos of one drone        (default 5)
  --retry-every <n>          re-send every n-th photo with the same photoId, as a retry; 0 = never (default 3)
  --images <dir>             upload the JPEGs in this folder instead of drawing sample frames
  --save <dir>               do not upload: write the drawn frames to this folder and print a curl command for each
  --size <WxH>               size of the drawn frames                (default 1600x1200)
  --lat <deg> --lon <deg>    where the sample flight starts          (default -3.215, 156.68)
  --allow-live               send even if the station is not a demo station
  --help
`;

const { values: opt } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    drones: { type: "string", default: "ALW-01:1,ALW-02:2" },
    count: { type: "string", default: "6" },
    interval: { type: "string", default: "5" },
    "retry-every": { type: "string", default: "3" },
    images: { type: "string" },
    save: { type: "string" },
    size: { type: "string", default: "1600x1200" },
    lat: { type: "string", default: "-3.215" },
    lon: { type: "string", default: "156.68" },
    "allow-live": { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (opt.help) {
  process.stdout.write(HELP);
  process.exit(0);
}

function fail(message) {
  console.error(`send-sample-photos: ${message}`);
  process.exit(1);
}

const base = opt.url.replace(/\/+$/, "");
const count = Number(opt.count);
const intervalMs = Number(opt.interval) * 1000;
const retryEvery = Number(opt["retry-every"]);
const sizeMatch = /^(\d+)x(\d+)$/i.exec(opt.size);
const startLat = Number(opt.lat);
const startLon = Number(opt.lon);
if (!Number.isInteger(count) || count < 0) fail("--count must be a whole number (0 = until Ctrl+C)");
if (opt.save && count === 0) fail("--save needs a --count");
if (opt.save && opt.images) fail("--save writes drawn frames; it cannot be combined with --images");
if (!Number.isFinite(intervalMs) || intervalMs < 0) fail("--interval must be a number of seconds");
if (!Number.isInteger(retryEvery) || retryEvery < 0) fail("--retry-every must be a whole number (0 = never)");
if (!sizeMatch) fail("--size must look like 1600x1200");
if (!(Math.abs(startLat) <= 90) || !(Math.abs(startLon) <= 180)) fail("--lat/--lon must be decimal degrees");
const frameW = Number(sizeMatch[1]);
const frameH = Number(sizeMatch[2]);

const drones = opt.drones
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s, index) => {
    const m = /^(.+):(\d{1,3})$/.exec(s);
    if (!m) fail(`--drones: "${s}" is not CALLSIGN:SYSID`);
    return { droneId: m[1].trim(), systemId: Number(m[2]), index, lat: startLat + index * 0.04, lon: startLon - index * 0.03, heading: 248 - index * 25, leg: 0, seq: 0 };
  });
if (!drones.length) fail("--drones is empty");

// ---- what to upload -------------------------------------------------------------------------------

/** mulberry32: the same photo number always draws the same sea. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

function dm(value, pos, neg, degDigits) {
  const a = Math.abs(value);
  const d = Math.floor(a);
  return `${String(d).padStart(degDigits, "0")}°${((a - d) * 60).toFixed(3).padStart(6, "0")}′${value >= 0 ? pos : neg}`;
}

/** A sea-coloured frame that cannot be mistaken for a real photo: it says what it is, and which upload it belongs to. */
function sampleSvg(drone, shot) {
  const W = frameW;
  const H = frameH;
  const u = W / 1600;
  const rand = rng(drone.systemId * 7919 + shot.seq * 104729);
  const hue = 205 - drone.index * 28;
  let waves = "";
  for (let i = 0; i < 520; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const len = (14 + rand() * 60) * u;
    const a = 0.35 + (rand() - 0.5) * 0.5;
    const light = rand() < 0.55;
    waves += `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + Math.cos(a) * len).toFixed(1)}" y2="${(y + Math.sin(a) * len).toFixed(1)}" stroke="${light ? "#cfe8ff" : "#021428"}" stroke-opacity="${(0.05 + rand() * 0.16).toFixed(2)}" stroke-width="${((1 + rand() * 2.5) * u).toFixed(1)}" stroke-linecap="round"/>`;
  }
  const lines = [
    `${drone.droneId} · SYS ${drone.systemId} · #${String(shot.seq).padStart(4, "0")}`,
    `${new Date(shot.capturedAt).toISOString().replace("T", " ").replace(/\.\d+Z$/, "Z")}`,
    `${dm(shot.lat, "N", "S", 2)} ${dm(shot.lon, "E", "W", 3)}`,
  ];
  const plateW = 1040 * u;
  const plateH = 400 * u;
  const px = (W - plateW) / 2;
  const py = (H - plateH) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sea" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="hsl(${hue} 72% 30%)"/>
      <stop offset="0.55" stop-color="hsl(${hue} 76% 23%)"/>
      <stop offset="1" stop-color="hsl(${hue} 80% 17%)"/>
    </linearGradient>
    <radialGradient id="glint" cx="${(0.2 + rand() * 0.6).toFixed(2)}" cy="${(0.15 + rand() * 0.7).toFixed(2)}" r="0.55">
      <stop offset="0" stop-color="#bfe2ff" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#bfe2ff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sea)"/>
  <rect width="${W}" height="${H}" fill="url(#glint)"/>
  ${waves}
  <text x="${W / 2}" y="${H / 2}" transform="rotate(-24 ${W / 2} ${H / 2})" text-anchor="middle" dominant-baseline="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="${330 * u}" fill="#ffffff" fill-opacity="0.07">SAMPLE</text>
  <rect x="${px}" y="${py}" width="${plateW}" height="${plateH}" rx="${18 * u}" fill="#03101f" fill-opacity="0.62" stroke="#ffb020" stroke-opacity="0.9" stroke-width="${4 * u}"/>
  <text x="${W / 2}" y="${py + 92 * u}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="${60 * u}" fill="#ffb020">SAMPLE PHOTO</text>
  <text x="${W / 2}" y="${py + 142 * u}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="${30 * u}" fill="#ffd27a">drawn by send-sample-photos — not taken by an aircraft</text>
  ${lines.map((line, i) => `<text x="${W / 2}" y="${py + (218 + i * 62) * u}" text-anchor="middle" font-family="DejaVu Sans Mono, Menlo, Consolas, monospace" font-weight="700" font-size="${46 * u}" fill="#e8f3ff">${xml(line)}</text>`).join("\n  ")}
</svg>`;
}

let sharp = null;
let library = null;
if (opt.images) {
  const dir = path.resolve(opt.images);
  const names = (await readdir(dir).catch(() => fail(`--images: cannot read ${dir}`))).filter((n) => /\.jpe?g$/i.test(n)).sort();
  if (!names.length) fail(`--images: no .jpg files in ${dir}`);
  library = names.map((n) => path.join(dir, n));
}
try {
  sharp = (await import("sharp")).default;
} catch {
  // sharp comes with Next.js as an optional dependency; without it frames cannot be drawn or measured
  if (!library) fail("the image library \"sharp\" is not installed, so sample frames cannot be drawn. Run npm ci, or pass --images <dir> to upload your own JPEGs.");
}

async function pictureFor(drone, shot) {
  if (!library) {
    const jpeg = await sharp(Buffer.from(sampleSvg(drone, shot))).jpeg({ quality: 82 }).toBuffer();
    return { jpeg, width: frameW, height: frameH };
  }
  const jpeg = await readFile(library[(shot.seq - 1 + drone.index * 3) % library.length]);
  let size = {};
  if (sharp) {
    const meta = await sharp(jpeg).metadata();
    // report the size as displayed, i.e. after the EXIF orientation is applied
    const turned = (meta.orientation ?? 1) >= 5;
    size = { width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height };
  }
  return { jpeg, ...size };
}

/** Next position of a drone flying 48-knot legs back and forth, as a search pattern would. */
function fly(drone, capturedAt = Date.now()) {
  const stepNm = (48 * Math.max(intervalMs, 1000)) / 3_600_000;
  if (drone.leg >= 8) {
    drone.leg = 0;
    drone.heading = (drone.heading + 180) % 360;
    drone.lat += 0.012; // move over to the next lane
  }
  drone.leg += 1;
  const h = (drone.heading * Math.PI) / 180;
  drone.lat += (stepNm * Math.cos(h)) / 60;
  drone.lon += (stepNm * Math.sin(h)) / (60 * Math.cos((drone.lat * Math.PI) / 180));
  drone.seq += 1;
  return {
    seq: drone.seq,
    photoId: `sample-${randomUUID()}`,
    capturedAt,
    lat: drone.lat,
    lon: drone.lon,
    altM: Math.round((400 + Math.sin(drone.seq * 1.7) * 3) * 10) / 10,
    headingDeg: drone.heading,
  };
}

// ---- uploading ------------------------------------------------------------------------------------

async function post(drone, shot, picture) {
  const form = new FormData();
  form.set("image", new Blob([picture.jpeg], { type: "image/jpeg" }), `${shot.photoId}.jpg`);
  form.set("photoId", shot.photoId);
  form.set("droneId", drone.droneId);
  form.set("systemId", String(drone.systemId));
  form.set("capturedAt", String(shot.capturedAt));
  form.set("lat", shot.lat.toFixed(6));
  form.set("lon", shot.lon.toFixed(6));
  form.set("altM", String(shot.altM));
  form.set("headingDeg", String(shot.headingDeg));
  if (picture.width && picture.height) {
    form.set("width", String(picture.width));
    form.set("height", String(picture.height));
  }
  const started = Date.now();
  const res = await fetch(`${base}/api/photos`, { method: "POST", body: form });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, ms: Date.now() - started };
}

const totals = { stored: 0, duplicates: 0, failed: 0 };

async function upload(drone, shot, picture, isRetry) {
  const label = `${drone.droneId} #${String(shot.seq).padStart(4, "0")}${isRetry ? " retry" : ""}`;
  // a phone keeps trying until the station answers; so does this, a few times
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const { status, body, ms } = await post(drone, shot, picture);
      if (status === 201) {
        totals.stored += 1;
        console.log(`${label}  → 201 stored (${Math.ceil(picture.jpeg.length / 1024)} KB, ${ms} ms)${body.warnings?.length ? `  warnings: ${body.warnings.join("; ")}` : ""}`);
      } else if (status === 200 && body.duplicate) {
        totals.duplicates += 1;
        console.log(`${label}  → 200 duplicate: already stored, nothing added (${ms} ms)`);
      } else {
        totals.failed += 1;
        console.log(`${label}  → ${status} ${body.error ?? ""} ${body.message ?? ""}`);
      }
      return;
    } catch (err) {
      console.log(`${label}  → no answer (${err.cause?.code ?? err.message}), attempt ${attempt}/4`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  totals.failed += 1;
}

// ---- --save: frames to disk, and the command that uploads each -------------------------------------

if (opt.save) {
  const dir = path.resolve(opt.save);
  await mkdir(dir, { recursive: true });
  for (let round = 1; round <= count; round++) {
    for (const drone of drones) {
      // dated as if taken `interval` apart, the last one just now
      const shot = fly(drone, Date.now() - (count - round) * intervalMs);
      const file = path.join(dir, `${drone.droneId.replace(/[^A-Za-z0-9._-]+/g, "_")}-${String(shot.seq).padStart(4, "0")}.jpg`);
      const { jpeg } = await pictureFor(drone, shot);
      await writeFile(file, jpeg);
      console.log(
        `curl -X POST ${base}/api/photos -F image=@${file} -F photoId=${shot.photoId} -F droneId=${drone.droneId} -F systemId=${drone.systemId} ` +
          `-F capturedAt=${shot.capturedAt} -F lat=${shot.lat.toFixed(6)} -F lon=${shot.lon.toFixed(6)} -F altM=${shot.altM} -F headingDeg=${shot.headingDeg} ` +
          `-F width=${frameW} -F height=${frameH}`,
      );
    }
  }
  process.exit(0);
}

let station;
try {
  const res = await fetch(`${base}/api/status`);
  station = await res.json();
  if (!res.ok) fail(`${base} answered ${res.status}: ${station.message ?? "photo store unavailable"}`);
} catch (err) {
  fail(`cannot reach a ground station at ${base} (${err.cause?.code ?? err.message}). Start one with "npm run demo" or "WALL_DEMO=1 npm run dev".`);
}
if (!station.demo && !opt["allow-live"]) {
  console.error(
    `send-sample-photos: ${base} is a live ground station, not a demo one.\n` +
      "Sample photos sent there are stored and shown alongside the real ones, and stay there.\n" +
      "Start a demo station instead (npm run demo), or pass --allow-live if that is what you intend,\n" +
      "for instance to bench-test a station that points at a scratch WALL_DATA_DIR.",
  );
  process.exit(2);
}

console.log(
  `Uploading to ${base}${station.demo ? " (demo station)" : " (LIVE station, --allow-live)"}: ${drones.map((d) => `${d.droneId}/sys ${d.systemId}`).join(", ")}; ` +
    `${count ? `${count} photo(s) each` : "until Ctrl+C"}, every ${intervalMs / 1000} s${retryEvery ? `, 1 in ${retryEvery} re-sent as a retry` : ""}.`,
);

let stopping = false;
process.on("SIGINT", () => {
  stopping = true;
});

for (let round = 1; (count === 0 || round <= count) && !stopping; round++) {
  for (const drone of drones) {
    if (stopping) break;
    const shot = fly(drone);
    const picture = await pictureFor(drone, shot);
    await upload(drone, shot, picture, false);
    if (retryEvery && shot.seq % retryEvery === 0) await upload(drone, shot, picture, true);
    // spread the drones over the interval so their photos do not land in the same instant
    if (!stopping) await new Promise((r) => setTimeout(r, intervalMs / drones.length));
  }
}

console.log(`Done: ${totals.stored} stored, ${totals.duplicates} retr${totals.duplicates === 1 ? "y" : "ies"} recognised as duplicates, ${totals.failed} failed.`);
process.exit(totals.failed ? 1 : 0);
