/**
 * GET /api/events — server-sent events: the wall's push channel.
 *
 *   hello   once, on connect: the station's clock and boot id
 *   photo   every newly stored photo, the moment it is stored
 *   ping    every few seconds, so a wall can tell a quiet feed from a dead connection
 *
 * The stream only announces; it carries no history. A wall fetches `GET /api/photos`
 * after each `hello`, so anything stored while it was disconnected is picked up there.
 */
import { getStore } from "@/lib/photos/store";
import { trackStream } from "@/lib/photos/streams";
import type { StreamHello } from "@/lib/photos/types";

export const dynamic = "force-dynamic";

const PING_INTERVAL_MS = 10_000;

export async function GET(request: Request): Promise<Response> {
  let store;
  try {
    store = await getStore();
  } catch {
    return new Response("Photo store unavailable\n", { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const encoder = new TextEncoder();
  let stop = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const send = (event: string, data: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          stop();
        }
      };

      const unsubscribe = store.subscribe((arrival) => send("photo", arrival));
      const ping = setInterval(() => send("ping", { serverTime: Date.now() }), PING_INTERVAL_MS);
      // ended from our side when the station is shutting down, see lib/photos/streams.ts
      const untrack = trackStream(() => stop());
      stop = () => {
        if (!open) return;
        open = false;
        clearInterval(ping);
        unsubscribe();
        untrack();
        request.signal.removeEventListener("abort", stop);
        try {
          controller.close();
        } catch {
          // already closed by the client going away
        }
      };
      request.signal.addEventListener("abort", stop);

      // Tell the browser to reconnect quickly after a drop, then greet.
      controller.enqueue(encoder.encode("retry: 2000\n\n"));
      const hello: StreamHello = { serverTime: Date.now(), bootId: store.bootId, lastSeq: store.lastSeq };
      send("hello", hello);
      if (request.signal.aborted) stop();
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // no-transform keeps the response compressor from buffering events
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
