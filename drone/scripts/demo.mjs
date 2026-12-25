#!/usr/bin/env node
/**
 * A populated wall without aircraft, in one command: starts a demo ground station
 * and feeds it sample photos through the real upload endpoint, so the receiver,
 * the store, the push channel and the wall are all exercised exactly as in flight.
 *
 *   npm run demo                 development server on port 3100, sample photos every 5 s
 *   npm run demo -- --prod       the production build instead (run `npm run build` first)
 *
 * The demo station runs with WALL_DEMO=1: its own port, its own data directory
 * (./data-demo, emptied at each start), and a banner across the wall saying the
 * photos are samples. It never touches the live store in ./data.
 */
import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: opt } = parseArgs({
  options: {
    port: { type: "string", default: "3100" },
    drones: { type: "string", default: "ALW-01:1,ALW-02:2" },
    interval: { type: "string", default: "5" },
    prod: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (opt.help) {
  process.stdout.write(`Start a demo ground station and feed it sample photos.

  --port <n>             port of the demo station                     (default 3100)
  --drones <list>        CALLSIGN:SYSID pairs to fly                  (default ALW-01:1,ALW-02:2)
  --interval <seconds>   time between photos of one drone             (default 5)
  --prod                 serve the production build (next start) instead of the dev server
  --keep                 keep the sample photos of the previous demo instead of starting empty
`);
  process.exit(0);
}

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.resolve(appDir, process.env.WALL_DATA_DIR || "data-demo");
const base = `http://localhost:${opt.port}`;
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");

// Start from an empty demo store — but only ever delete a directory that is marked as one.
if (!opt.keep) {
  const marker = await readFile(path.join(dataDir, "store.json"), "utf8").catch(() => null);
  if (marker !== null) {
    let kind;
    try {
      kind = JSON.parse(marker).kind;
    } catch {
      kind = undefined;
    }
    if (kind !== "demo") {
      console.error(`demo: ${dataDir} is not a demo store; refusing to empty it. Point WALL_DATA_DIR elsewhere.`);
      process.exit(1);
    }
    await rm(dataDir, { recursive: true, force: true });
  }
}

const children = [];
let shuttingDown = false;
function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500).unref();
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

const server = spawn(process.execPath, [nextBin, opt.prod ? "start" : "dev", "-p", opt.port], {
  cwd: appDir,
  stdio: "inherit",
  env: { ...process.env, WALL_DEMO: "1", WALL_DATA_DIR: dataDir, WALL_DRONES: opt.drones },
});
children.push(server);
server.on("exit", (code) => {
  if (!shuttingDown) {
    console.error(
      `demo: the ground station stopped (exit code ${code}).` +
        (opt.prod ? " Has the app been built? Run `npm run build` first." : " If `npm run dev` is already running for this app, stop it or use `npm run demo -- --prod`."),
    );
    shutdown(code ?? 1);
  }
});

// Wait until the station answers, then start uploading.
const deadline = Date.now() + 90_000;
for (;;) {
  if (shuttingDown) break;
  try {
    const res = await fetch(`${base}/api/status`);
    if (res.ok) break;
    const body = await res.json().catch(() => ({}));
    console.error(`demo: the station cannot use its photo store: ${body.message ?? res.status}`);
    shutdown(1);
    break;
  } catch {
    if (Date.now() > deadline) {
      console.error(`demo: no answer from ${base} after 90 s`);
      shutdown(1);
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

if (!shuttingDown) {
  console.log(`\ndemo: wall at ${base}/ — sample photos only, stored in ${dataDir}. Ctrl+C to stop.\n`);
  const uploader = spawn(
    process.execPath,
    [path.join(appDir, "scripts", "send-sample-photos.mjs"), "--url", base, "--drones", opt.drones, "--interval", opt.interval, "--count", "0"],
    { cwd: appDir, stdio: "inherit" },
  );
  children.push(uploader);
  uploader.on("exit", (code) => {
    if (!shuttingDown) shutdown(code ?? 1);
  });
}
