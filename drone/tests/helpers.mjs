/**
 * Test harness: runs the production server (`next start`) against a throw-away
 * data directory and talks to it over HTTP, the way a Cortex phone and the wall do.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");

export async function tempDataDir() {
  return mkdtemp(path.join(tmpdir(), "wall-test-"));
}

export async function removeDir(dir) {
  await rm(dir, { recursive: true, force: true });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/**
 * Start a ground station. Resolves once it answers HTTP — whether or not its
 * photo store could be opened, so tests can inspect a refusing station too.
 */
export async function startStation({ dataDir, env = {} }) {
  if (!existsSync(path.join(appDir, ".next", "BUILD_ID"))) {
    throw new Error("No production build found. Run `npm test` (which builds first) or `npm run build`.");
  }
  const port = await freePort();
  const output = [];
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: appDir,
    env: { ...process.env, WALL_DEMO: "", WALL_DRONES: "", WALL_MAX_PHOTO_MB: "", ...env, WALL_DATA_DIR: dataDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => output.push(d.toString()));
  child.stderr.on("data", (d) => output.push(d.toString()));
  const url = `http://127.0.0.1:${port}`;

  const deadline = Date.now() + 45_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`station exited early (${child.exitCode}):\n${output.join("")}`);
    try {
      await fetch(`${url}/api/status`);
      break;
    } catch {
      if (Date.now() > deadline) {
        child.kill("SIGKILL");
        throw new Error(`station did not come up:\n${output.join("")}`);
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  return {
    url,
    output,
    /** Stop the station the way an operator would (SIGTERM), or at once with `force`. Resolves with how it went. */
    async stop({ force = false } = {}) {
      if (child.exitCode !== null || child.signalCode !== null) return { ms: 0, forced: false };
      const started = Date.now();
      let forced = force;
      const exited = new Promise((r) => child.once("exit", r));
      child.kill(force ? "SIGKILL" : "SIGTERM");
      const timer = setTimeout(() => {
        forced = true;
        child.kill("SIGKILL");
      }, 10_000);
      await exited;
      clearTimeout(timer);
      return { ms: Date.now() - started, forced };
    },
  };
}

/**
 * Bytes that start like a JPEG. The receiver stores uploads untouched and only
 * checks the signature, so contract tests do not need a decodable picture.
 */
export function fakeJpeg(size = 2048) {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(Math.max(0, size - 6)), Buffer.from([0xff, 0xd9])]);
}

let counter = 0;

/** A complete, valid upload; override or delete (set to `undefined`) any field. */
export function photoFields(overrides = {}) {
  counter += 1;
  const fields = {
    photoId: `test-${process.pid}-${counter}-${randomBytes(4).toString("hex")}`,
    droneId: "ALW-01",
    systemId: 1,
    capturedAt: Date.now() - 1_000,
    lat: -3.1142,
    lon: 156.6312,
    altM: 401,
    headingDeg: 316,
    width: 4000,
    height: 3000,
    ...overrides,
  };
  for (const key of Object.keys(fields)) if (fields[key] === undefined) delete fields[key];
  return fields;
}

/** POST /api/photos exactly as the contract says: multipart/form-data with the JPEG in `image`. */
export async function upload(station, fields, jpeg = fakeJpeg(), { imageField = "image" } = {}) {
  const form = new FormData();
  if (jpeg) form.set(imageField, new Blob([jpeg], { type: "image/jpeg" }), "photo.jpg");
  for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
  const res = await fetch(`${station.url}/api/photos`, { method: "POST", body: form });
  return { status: res.status, headers: res.headers, body: await res.json() };
}

export async function getJson(station, pathname) {
  const res = await fetch(`${station.url}${pathname}`);
  return { status: res.status, body: await res.json() };
}

export function tile(snapshot, key) {
  return snapshot.drones.find((d) => d.key === key);
}

/**
 * Subscribe to the wall's push channel. `next()` resolves with the next event of
 * the given name, or rejects after `timeoutMs`.
 */
export async function openEvents(station) {
  const controller = new AbortController();
  const res = await fetch(`${station.url}/api/events`, { signal: controller.signal, headers: { Accept: "text/event-stream" } });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const queue = [];
  const waiters = [];
  let buffer = "";

  const ended = (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (!event || !data) continue;
          const message = { event, data: JSON.parse(data), at: Date.now() };
          const i = waiters.findIndex((w) => w.event === event);
          if (i >= 0) waiters.splice(i, 1)[0].resolve(message);
          else queue.push(message);
        }
      }
    } catch {
      // aborted by close()
    }
  })();

  return {
    status: res.status,
    contentType: res.headers.get("content-type"),
    next(event, timeoutMs = 5_000) {
      const i = queue.findIndex((m) => m.event === event);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { event, resolve };
        waiters.push(waiter);
        setTimeout(() => {
          const j = waiters.indexOf(waiter);
          if (j >= 0) {
            waiters.splice(j, 1);
            reject(new Error(`no "${event}" event within ${timeoutMs} ms`));
          }
        }, timeoutMs).unref();
      });
    },
    /** Resolves when the station ends the stream (or `close()` is called) */
    ended,
    /** Events of this name received so far and not yet consumed */
    pending(event) {
      return queue.filter((m) => m.event === event);
    },
    close() {
      controller.abort();
    },
  };
}
