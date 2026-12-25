import { UPLOAD_PATH } from "./contract";
import { LOOPBACK_WARNING, reachability } from "./network";
import { getStore } from "./store";

const LOG = "[ground-station]";

export async function announceStation(): Promise<void> {
  let store;
  try {
    store = await getStore();
  } catch (err) {
    // Keep serving: the wall shows this same message instead of an empty screen.
    console.error(`${LOG} PHOTO STORE UNAVAILABLE — uploads will be refused until this is fixed.`);
    console.error(`${LOG} ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  const { config } = store;
  const port = process.env.PORT;
  const reach = reachability();
  const lines = [
    `Allswell ground station — ${config.demo ? "DEMO (sample photos only, separate store)" : "live"}`,
    `  roster       ${config.roster.length ? config.roster.map((r) => `${r.callsign} (system id ${r.systemId})`).join(", ") : "not set (WALL_DRONES): a tile appears for each aircraft that uploads"}`,
  ];
  if (port) {
    for (const { address } of reach.addresses) {
      lines.push(`  wall         http://${address}:${port}/`, `  upload URL   http://${address}:${port}${UPLOAD_PATH}   (enter this in Cortex)`);
    }
    if (reach.loopbackOnly) lines.push(`  wall         http://localhost:${port}/`);
  }
  for (const line of lines) console.log(`${LOG} ${line}`);
  if (reach.loopbackOnly) console.warn(`${LOG} ${LOOPBACK_WARNING}`);
}
