/**
 * A station whose photo store cannot be used still comes up and says why —
 * to the operator, to the wall and to the phones — instead of failing silently.
 */
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { getJson, photoFields, removeDir, startStation, tempDataDir, upload } from "./helpers.mjs";

let scratch;
const stations = [];

async function start(options) {
  const station = await startStation(options);
  stations.push(station);
  return station;
}

before(async () => {
  scratch = await tempDataDir();
});

after(async () => {
  await Promise.all(stations.map((s) => s.stop({ force: true })));
  await removeDir(scratch);
});

describe("a data directory that cannot be used", () => {
  test("is named in every answer, and the wall page still loads to show it", async () => {
    // a directory cannot be made underneath a file
    const blocker = path.join(scratch, "not-a-directory");
    await writeFile(blocker, "");
    const dataDir = path.join(blocker, "data");
    const station = await start({ dataDir });

    const status = await getJson(station, "/api/status");
    assert.equal(status.status, 503);
    assert.equal(status.body.error, "storage_unavailable");
    assert.ok(status.body.message.includes(dataDir), status.body.message);

    const res = await upload(station, photoFields());
    assert.equal(res.status, 503, "the phone is told to try again later");
    assert.equal(res.body.error, "storage_unavailable");

    assert.equal((await fetch(`${station.url}/`)).status, 200);
    assert.match(station.output.join(""), /PHOTO STORE UNAVAILABLE/);

    // once the directory can be made, the station carries on without a restart
    await rm(blocker);
    assert.equal((await upload(station, photoFields())).status, 201);
    const recovered = await getJson(station, "/api/status");
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.totalPhotos, 1);
  });
});

describe("a data directory that never answers", () => {
  // Under /proc the kernel answers a mkdir in a way Node keeps retrying for ever: a stand-in for a disk that hangs.
  test("does not keep the station from starting: it comes up and reports the store as not open", { skip: process.platform !== "linux" }, async () => {
    const station = await start({ dataDir: "/proc/allswell-wall-test/data" });

    const status = await getJson(station, "/api/status");
    assert.equal(status.status, 503);
    assert.equal(status.body.error, "storage_unavailable");

    assert.equal((await fetch(`${station.url}/`)).status, 200);
    assert.match(station.output.join(""), /PHOTO STORE UNAVAILABLE/);
  });
});
