/**
 * GET /api/photos/<id>/image — the JPEG exactly as the phone uploaded it.
 *
 * A stored photo never changes, so it is served as immutable. The wall does not
 * load these full-size files into its tiles directly: it asks the image optimizer
 * (`/_next/image`) for screen-sized renditions, and the optimizer reads from here.
 */
import { promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { getStore, isPhotoKey } from "@/lib/photos/store";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Photo not found\n", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!isPhotoKey(id)) return notFound();

  let image;
  try {
    image = (await getStore()).image(id);
  } catch {
    return new Response("Photo store unavailable\n", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!image) return notFound();

  const headers = {
    "Content-Type": "image/jpeg",
    "Cache-Control": "public, max-age=31536000, immutable",
    ETag: `"${image.sha256}"`,
    "X-Content-Type-Options": "nosniff",
  };
  if (request.headers.get("if-none-match") === headers.ETag) return new Response(null, { status: 304, headers });

  let handle;
  try {
    handle = await fs.open(image.path, "r");
  } catch {
    // indexed but gone from disk, e.g. removed by hand while the station was running
    return notFound();
  }
  const body = Readable.toWeb(handle.createReadStream()) as ReadableStream<Uint8Array>;
  return new Response(body, { headers: { ...headers, "Content-Length": String(image.bytes) } });
}
