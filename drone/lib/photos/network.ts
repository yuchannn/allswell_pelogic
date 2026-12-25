/** Where this ground station can be reached from the mesh. Server only. */
import os from "node:os";
import type { StationAddress } from "./types";

export interface Reachability {
  /** Addresses a phone could upload to */
  addresses: StationAddress[];
  /** The server was bound to a loopback address: nothing outside this machine can reach it */
  loopbackOnly: boolean;
}

function interfaces(): StationAddress[] {
  const out: StationAddress[] = [];
  for (const [iface, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal) out.push({ iface, address: a.address });
    }
  }
  return out;
}

/**
 * `next start -H <address>` binds one address; without `-H` it binds them all.
 * Next.js records which in an internal variable — "localhost" standing for "all
 * interfaces". If that variable ever goes away, every interface is listed, as
 * for the default.
 */
export function reachability(): Reachability {
  const all = interfaces();
  let host: string | null = null;
  try {
    host = process.env.__NEXT_PRIVATE_ORIGIN ? new URL(process.env.__NEXT_PRIVATE_ORIGIN).hostname.replace(/^\[|\]$/g, "") : null;
  } catch {
    host = null;
  }
  if (!host || host === "localhost" || host === "0.0.0.0" || host === "::") return { addresses: all, loopbackOnly: false };
  if (host === "::1" || /^127\./.test(host)) return { addresses: [], loopbackOnly: true };
  const bound = all.filter((a) => a.address === host);
  return { addresses: bound.length ? bound : [{ iface: "", address: host }], loopbackOnly: false };
}

export const LOOPBACK_WARNING =
  "This station only listens on the loopback address, so phones on the mesh cannot upload to it. Start it without -H, or with -H set to the station's mesh address.";
