/**
 * Sample photos and real photos never share a store: a data directory belongs
 * either to a live station or to a demo station (WALL_DEMO=1), and each refuses
 * the other's.
 */
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { getJson, photoFields, removeDir, startStation, tempDataDir, upload } from "./helpers.mjs";

let liveDir;
let demoDir;
const stations = [];

async function start(options) {
  const station = await startStation(options);
  stations.push(station);
  return station;
}

async function storedFiles(dir) {
  const names = await readdir(path.join(dir, "photos"), { recursive: true }).catch(() => []);
  return names.filter((n) => n.endsWith(".jpg"));
}

before(async () => {
  liveDir = await tempDataDir();
  demoDir = await tempDataDir();
  const live = await start({ dataDir: liveDir });
  assert.equal((await upload(live, photoFields())).status, 201);
  await live.stop();
  const demo = await start({ dataDir: demoDir, env: { WALL_DEMO: "1" } });
  assert.equal((await upload(demo, photoFields({ photoId: "sample-1" }))).status, 201);
  await demo.stop();
});

after(async () => {
  await Promise.all(stations.map((s) => s.stop()));
  await removeDir(liveDir);
  await removeDir(demoDir);
});

describe("a demo station", () => {
  test("says it is one", async () => {
    const demo = await start({ dataDir: demoDir, env: { WALL_DEMO: "1" } });
    const { body } = await getJson(demo, "/api/status");
    assert.equal(body.demo, true);
    assert.equal(body.totalPhotos, 1);
    await demo.stop();
  });

  test("will not open, read or write the live photo store", async () => {
    const demo = await start({ dataDir: liveDir, env: { WALL_DEMO: "1" } });
    const status = await getJson(demo, "/api/status");
    assert.equal(status.status, 503);
    assert.equal(status.body.demo, true);
    assert.match(status.body.message, /live photos/);

    assert.equal((await getJson(demo, "/api/photos")).status, 503);
    const res = await upload(demo, photoFields({ photoId: "sample-2" }));
    assert.equal(res.status, 503);
    assert.equal(res.body.error, "storage_unavailable");
    assert.equal((await storedFiles(liveDir)).length, 1, "the live store is untouched");
    await demo.stop();
  });
});

describe("a live station", () => {
  test("will not serve a store of demo samples", async () => {
    const live = await start({ dataDir: demoDir });
    const status = await getJson(live, "/api/status");
    assert.equal(status.status, 503);
    assert.equal(status.body.demo, false);
    assert.match(status.body.message, /demo samples/);
    assert.equal((await getJson(live, "/api/photos")).status, 503);
    assert.equal((await fetch(`${live.url}/api/events`)).status, 503);
    assert.equal((await upload(live, photoFields())).status, 503);
    assert.equal((await storedFiles(demoDir)).length, 1, "nothing was added to the demo store");
    await live.stop();
  });

  test("still opens its own store afterwards", async () => {
    const live = await start({ dataDir: liveDir });
    const { status, body } = await getJson(live, "/api/status");
    assert.equal(status, 200);
    assert.equal(body.demo, false);
    assert.equal(body.totalPhotos, 1);
    await live.stop();
  });
});
