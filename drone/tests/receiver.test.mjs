/**
 * The upload contract, as a Cortex phone exercises it:
 * POST /api/photos with multipart/form-data, retried until acknowledged.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { connect } from "node:net";
import { after, before, describe, test } from "node:test";
import { fakeJpeg, getJson, photoFields, removeDir, startStation, tempDataDir, tile, upload } from "./helpers.mjs";

let dataDir;
let station;

before(async () => {
  dataDir = await tempDataDir();
  station = await startStation({ dataDir, env: { WALL_DRONES: "ALW-01:1,ALW-02:2", WALL_MAX_PHOTO_MB: "1" } });
});

after(async () => {
  await station?.stop();
  await removeDir(dataDir);
});

describe("a fresh ground station", () => {
  test("reports itself as live and shows an empty tile for every drone in the roster", async () => {
    const status = await getJson(station, "/api/status");
    assert.equal(status.status, 200);
    assert.equal(status.body.demo, false);
    assert.equal(status.body.uploadPath, "/api/photos");
    assert.equal(status.body.rosterConfigured, true);

    const { body: feed } = await getJson(station, "/api/photos");
    assert.deepEqual(
      feed.drones.map((d) => [d.key, d.listed, d.photoCount, d.latest]),
      [
        ["ALW-01#1", true, 0, null],
        ["ALW-02#2", true, 0, null],
      ],
    );
  });
});

describe("uploading a photo", () => {
  test("stores it and shows it under its drone with capture time and position", async () => {
    const jpeg = fakeJpeg(5000);
    const fields = photoFields({ droneId: "ALW-02", systemId: 2, capturedAt: 1_798_171_793_000, lat: -3.2, lon: 156.7, altM: 398.4, headingDeg: 271 });
    const res = await upload(station, fields, jpeg);

    assert.equal(res.status, 201);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.duplicate, false);
    assert.deepEqual(res.body.warnings, []);
    const photo = res.body.photo;
    assert.equal(photo.photoId, fields.photoId);
    assert.equal(photo.droneId, "ALW-02");
    assert.equal(photo.systemId, 2);
    assert.equal(photo.capturedAt, 1_798_171_793_000);
    assert.deepEqual(photo.position, { lat: -3.2, lon: 156.7 });
    assert.equal(photo.altM, 398.4);
    assert.equal(photo.headingDeg, 271);
    assert.equal(photo.width, 4000);
    assert.equal(photo.height, 3000);
    assert.equal(photo.bytes, jpeg.length);
    assert.equal(res.headers.get("location"), `/api/photos/${photo.id}/image`);

    const { body: feed } = await getJson(station, "/api/photos");
    assert.ok(feed.photos.some((p) => p.id === photo.id));
    assert.equal(tile(feed, "ALW-02#2").latest.id, photo.id);
    assert.notEqual(tile(feed, "ALW-01#1").latest?.id, photo.id);

    // the stored JPEG is the uploaded one, byte for byte, and never changes
    const image = await fetch(`${station.url}/api/photos/${photo.id}/image`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/jpeg");
    assert.match(image.headers.get("cache-control"), /immutable/);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), jpeg);
    assert.equal(image.headers.get("etag"), `"${createHash("sha256").update(jpeg).digest("hex")}"`);
  });

  test("accepts an upload without the optional altM and headingDeg, and shows them as absent", async () => {
    const res = await upload(station, photoFields({ altM: undefined, headingDeg: undefined }));
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.warnings, []);
    assert.equal(res.body.photo.altM, null);
    assert.equal(res.body.photo.headingDeg, null);
  });

  test("answers 404 for an image that does not exist", async () => {
    assert.equal((await fetch(`${station.url}/api/photos/${"0".repeat(64)}/image`)).status, 404);
    assert.equal((await fetch(`${station.url}/api/photos/..%2F..%2Fstore.json/image`)).status, 404);
  });
});

describe("retries", () => {
  test("a re-upload of the same photoId is acknowledged and changes nothing", async () => {
    const jpeg = fakeJpeg();
    const fields = photoFields();
    const first = await upload(station, fields, jpeg);
    assert.equal(first.status, 201);
    const before = (await getJson(station, "/api/photos")).body;
    const statusBefore = (await getJson(station, "/api/status")).body;

    const retry = await upload(station, fields, jpeg);
    assert.equal(retry.status, 200, "a retry must succeed, or the phone would keep retrying");
    assert.equal(retry.body.ok, true);
    assert.equal(retry.body.duplicate, true);
    assert.deepEqual(retry.body.photo, first.body.photo, "the retry is answered with the copy stored first");

    const afterRetry = (await getJson(station, "/api/photos")).body;
    assert.equal(afterRetry.totalPhotos, before.totalPhotos);
    assert.equal(afterRetry.lastSeq, before.lastSeq);
    assert.equal(afterRetry.photos.filter((p) => p.photoId === fields.photoId).length, 1);
    assert.equal(tile(afterRetry, "ALW-01#1").photoCount, tile(before, "ALW-01#1").photoCount);
    const statusAfter = (await getJson(station, "/api/status")).body;
    assert.equal(statusAfter.counters.duplicates, statusBefore.counters.duplicates + 1);
  });

  test("a retry that overlaps its first attempt still stores the photo once", async () => {
    const jpeg = fakeJpeg(200_000);
    const fields = photoFields();
    const results = await Promise.all([upload(station, fields, jpeg), upload(station, fields, jpeg), upload(station, fields, jpeg)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 201]);
    const { body: feed } = await getJson(station, "/api/photos");
    assert.equal(feed.photos.filter((p) => p.photoId === fields.photoId).length, 1);
  });

  test("the same photoId with different image data is refused, not silently dropped", async () => {
    const fields = photoFields();
    const original = fakeJpeg();
    assert.equal((await upload(station, fields, original)).status, 201);

    const clash = await upload(station, { ...fields, droneId: "ALW-02", systemId: 2 }, fakeJpeg());
    assert.equal(clash.status, 409);
    assert.equal(clash.body.ok, false);
    assert.equal(clash.body.error, "photo_id_conflict");

    const { body: feed } = await getJson(station, "/api/photos");
    const stored = feed.photos.filter((p) => p.photoId === fields.photoId);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].droneId, "ALW-01", "the first copy is kept");
    const image = await fetch(`${station.url}/api/photos/${stored[0].id}/image`);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), original);
  });
});

describe("a transfer that breaks off", () => {
  /** Send the start of a multipart upload over a raw socket, then drop the connection. */
  function sendPartial(fields, jpeg, fraction) {
    const boundary = "----walltest";
    const head = Object.entries(fields)
      .map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
      .join("");
    const body = Buffer.concat([
      Buffer.from(`${head}--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
      jpeg,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const { hostname, port } = new URL(station.url);
    return new Promise((resolve, reject) => {
      const socket = connect(Number(port), hostname, () => {
        socket.write(`POST /api/photos HTTP/1.1\r\nHost: ${hostname}:${port}\r\nContent-Type: multipart/form-data; boundary=${boundary}\r\nContent-Length: ${body.length}\r\n\r\n`);
        socket.write(body.subarray(0, Math.floor(body.length * fraction)), () => setTimeout(() => socket.destroy(), 150));
      });
      socket.on("close", resolve);
      socket.on("error", reject);
    });
  }

  test("stores nothing, is not held against the phone as a refusal, and the retry goes through", async () => {
    const jpeg = fakeJpeg(400_000);
    const fields = photoFields();
    const before = (await getJson(station, "/api/status")).body;

    await sendPartial(fields, jpeg, 0.6);
    await new Promise((r) => setTimeout(r, 300));

    const afterDrop = (await getJson(station, "/api/status")).body;
    assert.equal(afterDrop.totalPhotos, before.totalPhotos);
    assert.equal(afterDrop.counters.rejected, before.counters.rejected);
    const { body: feed } = await getJson(station, "/api/photos");
    assert.ok(!feed.photos.some((p) => p.photoId === fields.photoId));

    const retry = await upload(station, fields, jpeg);
    assert.equal(retry.status, 201);
    const image = await fetch(`${station.url}/api/photos/${retry.body.photo.id}/image`);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), jpeg);
  });

  test("a body that arrives whole but is not valid multipart is refused", async () => {
    const res = await fetch(`${station.url}/api/photos`, {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=xyz" },
      body: "--xyz\r\nContent-Disposition: form-data; name=\"photoId\"\r\n\r\nabc",
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, "malformed_body");
  });
});

describe("mapping a photo to its tile", () => {
  test("droneId and systemId together select the tile", async () => {
    const a = await upload(station, photoFields({ droneId: "ALW-01", systemId: 1 }));
    const b = await upload(station, photoFields({ droneId: "ALW-02", systemId: 2 }));
    const { body: feed } = await getJson(station, "/api/photos");
    assert.equal(tile(feed, "ALW-01#1").latest.id, a.body.photo.id);
    assert.equal(tile(feed, "ALW-02#2").latest.id, b.body.photo.id);
  });

  test("callsigns differing only in case or spacing are the same drone", async () => {
    const res = await upload(station, photoFields({ droneId: "  alw-02 ", systemId: 2 }));
    assert.equal(res.status, 201);
    const { body: feed } = await getJson(station, "/api/photos");
    assert.equal(tile(feed, "ALW-02#2").latest.id, res.body.photo.id);
  });

  test("a known callsign with an unexpected system id gets its own, flagged tile instead of being merged", async () => {
    const res = await upload(station, photoFields({ droneId: "ALW-01", systemId: 9 }));
    assert.equal(res.status, 201);
    const { body: feed } = await getJson(station, "/api/photos");

    const stray = tile(feed, "ALW-01#9");
    assert.equal(stray.listed, false);
    assert.equal(stray.latest.id, res.body.photo.id);
    assert.deepEqual(stray.otherSystemIds, [1]);
    const expected = tile(feed, "ALW-01#1");
    assert.deepEqual(expected.otherSystemIds, [9]);
    assert.notEqual(expected.latest?.id, res.body.photo.id);
    // roster tiles keep their place; the stray one follows them
    assert.deepEqual(
      feed.drones.map((d) => d.key),
      ["ALW-01#1", "ALW-02#2", "ALW-01#9"],
    );
  });
});

describe("ordering", () => {
  test("photos are listed newest capture first, even when an older one arrives late", async () => {
    const base = Date.now() + 60_000; // newer than anything else in this store
    const newer = await upload(station, photoFields({ droneId: "ALW-02", systemId: 2, capturedAt: base + 20_000 }));
    const older = await upload(station, photoFields({ droneId: "ALW-02", systemId: 2, capturedAt: base + 10_000 }));
    assert.ok(older.body.photo.seq > newer.body.photo.seq, "the older photo arrived later");

    const { body: feed } = await getJson(station, "/api/photos");
    assert.deepEqual(
      feed.photos.slice(0, 2).map((p) => p.id),
      [newer.body.photo.id, older.body.photo.id],
    );
    assert.equal(tile(feed, "ALW-02#2").latest.id, newer.body.photo.id, "the tile keeps showing the newest capture");
    for (let i = 1; i < feed.photos.length; i++) assert.ok(feed.photos[i - 1].capturedAt >= feed.photos[i].capturedAt);
  });
});

describe("uploads that cannot be stored or attributed are refused", () => {
  const refused = async (overrides, field, { jpeg, options } = {}) => {
    const before = (await getJson(station, "/api/photos")).body.totalPhotos;
    const res = await upload(station, photoFields(overrides), jpeg === undefined ? fakeJpeg() : jpeg, options);
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error, "invalid_fields");
    assert.ok(res.body.fields[field], `expected a reason for "${field}", got ${JSON.stringify(res.body.fields)}`);
    assert.equal((await getJson(station, "/api/photos")).body.totalPhotos, before, "nothing was stored");
    return res;
  };

  test("missing photoId", () => refused({ photoId: undefined }, "photoId"));
  test("blank photoId", () => refused({ photoId: "   " }, "photoId"));
  test("missing droneId", () => refused({ droneId: undefined }, "droneId"));
  test("missing systemId", () => refused({ systemId: undefined }, "systemId"));
  test("systemId that is not an integer", () => refused({ systemId: "1.5" }, "systemId"));
  test("systemId outside 0–255", () => refused({ systemId: 256 }, "systemId"));
  test("missing capturedAt", () => refused({ capturedAt: undefined }, "capturedAt"));
  test("capturedAt that is not a number", () => refused({ capturedAt: "2026-12-25T04:09:53Z" }, "capturedAt"));
  test("missing image", () => refused({}, "image", { jpeg: null }));
  test("image sent under another field name", () => refused({}, "image", { options: { imageField: "file" } }));

  test("capturedAt in seconds instead of milliseconds is called out as such", async () => {
    const res = await refused({ capturedAt: Math.floor(Date.now() / 1000) }, "capturedAt");
    assert.match(res.body.fields.capturedAt, /seconds/);
  });

  test("every problem is reported at once", async () => {
    const res = await upload(station, { lat: 1, lon: 2 }, fakeJpeg());
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body.fields).sort(), ["capturedAt", "droneId", "photoId", "systemId"]);
  });

  test("an image that is not a JPEG", async () => {
    const res = await upload(station, photoFields(), Buffer.from("\x89PNG\r\n\x1a\n not a jpeg at all", "latin1"));
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "not_jpeg");
  });

  test("a body that is not multipart/form-data", async () => {
    const res = await fetch(`${station.url}/api/photos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(photoFields()) });
    assert.equal(res.status, 415);
    assert.equal((await res.json()).error, "not_multipart");
  });

  test("a photo larger than the station accepts", async () => {
    const res = await upload(station, photoFields(), fakeJpeg(1024 * 1024 + 300 * 1024));
    assert.equal(res.status, 413);
    assert.equal(res.body.error, "too_large");
  });

  test("refusals are counted and the latest reason is kept for the wall", async () => {
    const before = (await getJson(station, "/api/status")).body;
    await upload(station, photoFields({ droneId: undefined }));
    const after = (await getJson(station, "/api/status")).body;
    assert.equal(after.counters.rejected, before.counters.rejected + 1);
    assert.match(after.lastRejection.reason, /droneId/);
  });
});

describe("metadata that is missing or unusable never costs the photo", () => {
  test("no position: stored, reported back, and marked unknown — not placed at 0,0", async () => {
    const res = await upload(station, photoFields({ lat: undefined, lon: undefined }));
    assert.equal(res.status, 201);
    assert.equal(res.body.photo.position, null);
    assert.ok(res.body.warnings.some((w) => /lat\/lon/.test(w)));
  });

  test("half a position or an out-of-range one is unknown too", async () => {
    const half = await upload(station, photoFields({ lon: undefined }));
    assert.equal(half.body.photo.position, null);
    const wild = await upload(station, photoFields({ lat: 123.4 }));
    assert.equal(wild.status, 201);
    assert.equal(wild.body.photo.position, null);
  });

  test("unparsable altM and headingDeg are dropped with a warning", async () => {
    const res = await upload(station, photoFields({ altM: "high", headingDeg: "NaN" }));
    assert.equal(res.status, 201);
    assert.equal(res.body.photo.altM, null);
    assert.equal(res.body.photo.headingDeg, null);
    assert.equal(res.body.warnings.length, 2);
  });

  test("missing width and height are stored as unknown", async () => {
    const res = await upload(station, photoFields({ width: undefined, height: undefined }));
    assert.equal(res.status, 201);
    assert.equal(res.body.photo.width, null);
    assert.equal(res.body.photo.height, null);
  });

  test("a heading of 360 or −90 is normalised into 0–360", async () => {
    assert.equal((await upload(station, photoFields({ headingDeg: 360 }))).body.photo.headingDeg, 0);
    assert.equal((await upload(station, photoFields({ headingDeg: -90 }))).body.photo.headingDeg, 270);
  });
});

describe("what the wall is told about a photo", () => {
  test("only what was uploaded and when it arrived — no classifier output of any kind", async () => {
    const res = await upload(station, photoFields());
    assert.deepEqual(Object.keys(res.body.photo).sort(), [
      "altM",
      "bytes",
      "capturedAt",
      "droneId",
      "headingDeg",
      "height",
      "id",
      "photoId",
      "position",
      "receivedAt",
      "seq",
      "systemId",
      "width",
    ]);
  });
});
