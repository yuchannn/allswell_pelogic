/**
 * How the wall learns about photos: a snapshot, a push channel, deltas after a
 * dropped connection — and the same photos again after the station restarts.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { fakeJpeg, getJson, openEvents, photoFields, removeDir, startStation, tempDataDir, tile, upload } from "./helpers.mjs";

let dataDir;
let station;

before(async () => {
  dataDir = await tempDataDir();
  station = await startStation({ dataDir });
});

after(async () => {
  await station?.stop();
  await removeDir(dataDir);
});

describe("push channel", () => {
  test("announces a stored photo to a connected wall right away, with the tiles as they now stand", async () => {
    const events = await openEvents(station);
    try {
      assert.equal(events.status, 200);
      assert.match(events.contentType, /^text\/event-stream/);
      const hello = await events.next("hello");
      assert.equal(typeof hello.data.bootId, "string");
      assert.ok(Math.abs(hello.data.serverTime - Date.now()) < 5_000);

      const sent = Date.now();
      const res = await upload(station, photoFields({ droneId: "ALW-02", systemId: 2 }));
      assert.equal(res.status, 201);
      const arrival = await events.next("photo", 3_000);
      assert.ok(arrival.at - sent < 2_000, `the wall heard about it after ${arrival.at - sent} ms`);
      assert.deepEqual(arrival.data.photo, res.body.photo);
      assert.equal(arrival.data.lastSeq, res.body.photo.seq);
      assert.equal(tile(arrival.data, "ALW-02#2").latest.id, res.body.photo.id);
    } finally {
      events.close();
    }
  });

  test("does not announce a retried duplicate or a refused upload", async () => {
    const events = await openEvents(station);
    try {
      await events.next("hello");
      const jpeg = fakeJpeg();
      const fields = photoFields();
      await upload(station, fields, jpeg);
      await events.next("photo");

      assert.equal((await upload(station, fields, jpeg)).status, 200);
      assert.equal((await upload(station, photoFields({ capturedAt: undefined }))).status, 400);
      const marker = await upload(station, photoFields());
      const next = await events.next("photo");
      assert.equal(next.data.photo.id, marker.body.photo.id, "the next announcement is the next new photo");
      assert.equal(events.pending("photo").length, 0);
    } finally {
      events.close();
    }
  });

  test("reaches every connected wall", async () => {
    const walls = await Promise.all([openEvents(station), openEvents(station), openEvents(station)]);
    try {
      await Promise.all(walls.map((w) => w.next("hello")));
      const res = await upload(station, photoFields());
      const heard = await Promise.all(walls.map((w) => w.next("photo")));
      for (const h of heard) assert.equal(h.data.photo.id, res.body.photo.id);
    } finally {
      for (const w of walls) w.close();
    }
  });
});

describe("catching up", () => {
  test("a wall that was away gets exactly the photos that arrived meanwhile", async () => {
    const seen = (await getJson(station, "/api/photos")).body;
    const a = await upload(station, photoFields());
    const b = await upload(station, photoFields({ droneId: "ALW-02", systemId: 2 }));

    const { body: delta } = await getJson(station, `/api/photos?boot=${seen.bootId}&after=${seen.lastSeq}`);
    assert.equal(delta.reset, false);
    assert.deepEqual(
      delta.photos.map((p) => p.id),
      [a.body.photo.id, b.body.photo.id],
    );
    assert.equal(delta.lastSeq, b.body.photo.seq);

    const { body: nothing } = await getJson(station, `/api/photos?boot=${delta.bootId}&after=${delta.lastSeq}`);
    assert.equal(nothing.reset, false);
    assert.deepEqual(nothing.photos, []);
  });

  test("a wall holding state from another station run is told to start over", async () => {
    const { body } = await getJson(station, "/api/photos?boot=not-this-boot&after=3");
    assert.equal(body.reset, true);
    assert.equal(body.photos.length, body.totalPhotos);
  });
});

describe("restart", () => {
  test("photos and their metadata survive, and a retry after the restart is still recognised", async () => {
    const jpeg = fakeJpeg(30_000);
    const fields = photoFields({ droneId: "ALW-02", systemId: 2, lat: 22.6273, lon: 120.3014, altM: undefined });
    const stored = (await upload(station, fields, jpeg)).body.photo;
    const before = (await getJson(station, "/api/photos")).body;

    await station.stop();
    station = await startStation({ dataDir });

    const afterRestart = (await getJson(station, "/api/photos")).body;
    assert.notEqual(afterRestart.bootId, before.bootId);
    assert.equal(afterRestart.totalPhotos, before.totalPhotos);
    assert.deepEqual(
      afterRestart.photos.map((p) => p.id),
      before.photos.map((p) => p.id),
    );
    const again = afterRestart.photos.find((p) => p.id === stored.id);
    assert.deepEqual({ ...again, seq: 0 }, { ...stored, seq: 0 });
    const image = await fetch(`${station.url}/api/photos/${stored.id}/image`);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), jpeg);

    const retry = await upload(station, fields, jpeg);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.duplicate, true);
    assert.equal((await getJson(station, "/api/photos")).body.totalPhotos, before.totalPhotos);
  });
});

describe("stopping the station", () => {
  test("ends the push stream and exits, instead of lingering for as long as a wall is connected", async () => {
    const events = await openEvents(station);
    try {
      await events.next("hello");
      const stopped = station.stop();
      const streamEnded = await Promise.race([events.ended.then(() => true), new Promise((r) => setTimeout(() => r(false), 5_000))]);
      assert.equal(streamEnded, true, "the wall's stream was ended by the station");
      const { forced } = await stopped;
      assert.equal(forced, false, "the station exited on SIGTERM without having to be killed");
    } finally {
      events.close();
      station = await startStation({ dataDir });
    }
  });
});

describe("with no roster configured", () => {
  test("a tile appears for each aircraft as it uploads, ordered by callsign", async () => {
    const { body: feed } = await getJson(station, "/api/photos");
    assert.equal(feed.rosterConfigured, false);
    assert.deepEqual(
      feed.drones.map((d) => [d.key, d.listed]),
      [
        ["ALW-01#1", false],
        ["ALW-02#2", false],
      ],
    );
  });
});
