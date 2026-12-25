/**
 * POST /api/photos — receiver for photos uploaded by a drone's Cortex phone.
 * GET  /api/photos — what the wall shows: the newest photos and the state of every tile.
 *
 * The upload contract and its validation rule are described in lib/photos/contract.ts.
 */
import type { NextRequest } from "next/server";
import { looksLikeJpeg, parseUploadFields } from "@/lib/photos/contract";
import { getStore, StorageFullError, StoreUnavailableError, type PhotoStore } from "@/lib/photos/store";
import type { UploadAccepted, UploadErrorCode, UploadRejected } from "@/lib/photos/types";

export const dynamic = "force-dynamic";

/** Room for the multipart framing and the text fields around the JPEG */
const BODY_OVERHEAD_BYTES = 256 * 1024;
/** Newest photos sent to a wall that is starting up or resynchronising */
const SNAPSHOT_LIMIT = 300;
/** …and at least this many of each drone, however quiet it has been */
const SNAPSHOT_PER_DRONE = 24;
/** Beyond this many missed arrivals a fresh snapshot is cheaper than a delta */
const DELTA_LIMIT = 500;

const NO_STORE = { "Cache-Control": "no-store" };

function rejected(status: number, error: UploadErrorCode, message: string, fields?: Record<string, string>): Response {
  const body: UploadRejected = { ok: false, error, message, ...(fields ? { fields } : {}) };
  return Response.json(body, { status, headers: NO_STORE });
}

async function openStore(): Promise<PhotoStore | Response> {
  try {
    return await getStore();
  } catch (err) {
    const message = err instanceof StoreUnavailableError ? err.message : "The photo store could not be opened.";
    if (!(err instanceof StoreUnavailableError)) console.error("[ground-station] photo store failed to open", err);
    return rejected(503, "storage_unavailable", message);
  }
}

/** Read the request body, giving up as soon as it exceeds `maxBytes` instead of buffering whatever is sent. */
async function readBody(request: Request, maxBytes: number): Promise<Buffer | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

export async function POST(request: Request): Promise<Response> {
  const store = await openStore();
  if (store instanceof Response) return store;

  // The server fills this in with the peer address when no proxy has; on the mesh it tells the phones apart.
  const sender =
    request.headers
      .get("x-forwarded-for")
      ?.split(",")[0]
      ?.trim()
      .replace(/^::ffff:/, "") // an IPv4 peer on a dual-stack socket
      .slice(0, 64) || "unknown address";
  const refuse = (status: number, error: UploadErrorCode, message: string, fields?: Record<string, string>) => {
    store.noteRejection(`from ${sender}: ${message}`);
    return rejected(status, error, message, fields);
  };
  const maxPhotoBytes = store.config.maxPhotoBytes;
  const tooLarge = () => refuse(413, "too_large", `The photo is larger than this ground station accepts (${Math.floor(maxPhotoBytes / 1024 / 1024)} MB).`);

  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\b/i.test(contentType)) {
    return refuse(415, "not_multipart", "Send the photo as multipart/form-data with the JPEG in a file part named \"image\".");
  }

  let body: Buffer | null;
  try {
    body = await readBody(request, maxPhotoBytes + BODY_OVERHEAD_BYTES);
  } catch {
    // The connection dropped mid-transfer. Nothing was refused: the phone retries with the same photoId.
    console.warn(`[ground-station] an upload from ${sender} was cut off before it completed`);
    return rejected(400, "malformed_body", "The upload was cut off before it completed.");
  }
  if (body === null) return tooLarge();

  let form: FormData;
  try {
    form = await new Response(new Uint8Array(body), { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return refuse(400, "malformed_body", "The multipart body is incomplete or malformed.");
  }

  const parsed = parseUploadFields((name) => {
    const value = form.get(name);
    return typeof value === "string" ? value : null;
  });
  const errors: Record<string, string> = parsed.ok ? {} : { ...parsed.errors };

  const image = form.get("image");
  if (image === null || typeof image === "string") errors.image = "required: the JPEG as a file part";
  else if (image.size === 0) errors.image = "the file part is empty";

  if (!parsed.ok || image === null || typeof image === "string" || image.size === 0) {
    const summary = Object.entries(errors)
      .map(([field, reason]) => `${field} — ${reason}`)
      .join("; ");
    return refuse(400, "invalid_fields", `Upload refused: ${summary}.`, errors);
  }
  const { fields, warnings } = parsed;

  if (image.size > maxPhotoBytes) return tooLarge();
  const bytes = Buffer.from(await image.arrayBuffer());
  if (!looksLikeJpeg(bytes)) {
    return refuse(400, "not_jpeg", `photoId ${JSON.stringify(fields.photoId)} from ${fields.droneId}: the "image" part is not a JPEG.`);
  }

  try {
    const result = await store.ingest(fields, bytes);
    if (result.status === "conflict") {
      const first = result.existing;
      return refuse(
        409,
        "photo_id_conflict",
        `photoId ${JSON.stringify(fields.photoId)} was already received from ${first.droneId} (system id ${first.systemId}) with different image data. ` +
          "A photoId must identify exactly one photo; the first copy was kept and this upload was not stored.",
      );
    }
    const accepted: UploadAccepted = { ok: true, duplicate: result.status === "duplicate", photo: result.photo, warnings };
    console.log(
      `[ground-station] ${result.status === "created" ? "stored" : "duplicate ignored:"} ${fields.droneId} (system id ${fields.systemId}) ` +
        `photoId ${JSON.stringify(fields.photoId)}, ${Math.ceil(bytes.length / 1024)} KB, from ${sender}` +
        (warnings.length ? ` — ${warnings.join("; ")}` : ""),
    );
    return Response.json(accepted, {
      status: result.status === "created" ? 201 : 200,
      headers: { ...NO_STORE, Location: `/api/photos/${result.photo.id}/image` },
    });
  } catch (err) {
    if (err instanceof StorageFullError) return refuse(507, "storage_full", `The ground station is out of disk space. ${err.message}.`);
    console.error("[ground-station] failed to store an upload", err);
    return refuse(500, "storage_unavailable", "The ground station could not store the photo. It is safe to retry.");
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  const store = await openStore();
  if (store instanceof Response) return store;

  // A wall that is already showing photos asks only for what arrived since: ?boot=<bootId>&after=<seq>
  const params = request.nextUrl.searchParams;
  const after = params.get("after");
  if (after !== null && /^\d+$/.test(after) && params.get("boot") === store.bootId) {
    const delta = store.since(Number(after), DELTA_LIMIT);
    if (delta) return Response.json(delta, { headers: NO_STORE });
  }
  return Response.json(store.snapshot(SNAPSHOT_LIMIT, SNAPSHOT_PER_DRONE), { headers: NO_STORE });
}
