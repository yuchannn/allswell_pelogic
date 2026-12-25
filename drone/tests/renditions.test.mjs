/**
 * The wall never loads the phones' full-size JPEGs into its tiles: it asks the
 * image optimizer for screen-sized renditions of them. These tests use real,
 * decodable JPEGs, so they need `sharp` (installed with Next.js).
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { photoFields, removeDir, startStation, tempDataDir, upload } from "./helpers.mjs";

const sharp = await import("sharp").then((m) => m.default, () => null);
const skip = sharp ? false : "sharp is not installed";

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

function realJpeg(width, height, orientation) {
  const image = sharp({ create: { width, height, channels: 3, background: { r: 12, g: 74, b: 128 } } });
  return (orientation ? image.withMetadata({ orientation }) : image).jpeg({ quality: 80 }).toBuffer();
}

function rendition(id, width) {
  return fetch(`${station.url}/_next/image?url=${encodeURIComponent(`/api/photos/${id}/image`)}&w=${width}&q=75`, { headers: { Accept: "image/webp,*/*" } });
}

describe("renditions", { skip }, () => {
  test("a stored photo is served resized to the width the wall asks for", async () => {
    const { body } = await upload(station, photoFields({ width: 1600, height: 1200 }), await realJpeg(1600, 1200));
    const res = await rendition(body.photo.id, 384);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/webp");
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    assert.equal(meta.width, 384);
    assert.equal(meta.height, 288);
  });

  test("a photo stored sideways with an EXIF orientation is shown upright", async () => {
    // the sensor's 1600 × 1200 frame, tagged "rotate 90° to display": a portrait photo
    const { body } = await upload(station, photoFields({ width: 1200, height: 1600 }), await realJpeg(1600, 1200, 6));
    const meta = await sharp(Buffer.from(await (await rendition(body.photo.id, 384)).arrayBuffer())).metadata();
    assert.equal(meta.width, 384);
    assert.equal(meta.height, 512);
  });

  test("only uploaded photos can be resized", async () => {
    const res = await fetch(`${station.url}/_next/image?url=${encodeURIComponent("/api/status")}&w=384&q=75`);
    assert.equal(res.status, 400);
  });
});
