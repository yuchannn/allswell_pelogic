/**
 * GET /api/status — how the ground station itself is doing: where it listens,
 * where it stores, how much room is left, and what it has accepted or refused.
 */
import os from "node:os";
import type { NextRequest } from "next/server";
import { loadConfig } from "@/lib/photos/config";
import { UPLOAD_PATH } from "@/lib/photos/contract";
import { getStore, StoreUnavailableError } from "@/lib/photos/store";
import type { StationAddress, StationStatus } from "@/lib/photos/types";

export const dynamic = "force-dynamic";

/** Non-loopback IPv4 addresses: what a phone on the mesh could be pointed at. */
function addresses(): StationAddress[] {
  const out: StationAddress[] = [];
  for (const [iface, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal) out.push({ iface, address: a.address });
    }
  }
  return out;
}

function listeningPort(request: NextRequest): number | null {
  // `next start` / `next dev` export the port they bound; fall back to the one this request came in on.
  const fromEnv = Number(process.env.PORT);
  if (Number.isInteger(fromEnv) && fromEnv > 0) return fromEnv;
  const fromUrl = Number(request.nextUrl.port);
  return Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : null;
}

export async function GET(request: NextRequest): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  let store;
  try {
    store = await getStore();
  } catch (err) {
    const config = loadConfig();
    return Response.json(
      {
        ok: false,
        error: "storage_unavailable",
        message: err instanceof StoreUnavailableError ? err.message : "The photo store could not be opened.",
        demo: config.demo,
        dataDir: config.dataDir,
      },
      { status: 503, headers },
    );
  }

  const status: StationStatus = {
    serverTime: Date.now(),
    bootId: store.bootId,
    startedAt: store.startedAt,
    demo: store.config.demo,
    port: listeningPort(request),
    addresses: addresses(),
    uploadPath: UPLOAD_PATH,
    dataDir: store.config.dataDir,
    disk: await store.diskSpace(),
    maxPhotoBytes: store.config.maxPhotoBytes,
    totalPhotos: store.totalPhotos,
    counters: { ...store.counters },
    lastRejection: store.lastRejection,
    rosterConfigured: store.config.roster.length > 0,
    configWarnings: store.config.warnings,
  };
  return Response.json(status, { headers });
}
