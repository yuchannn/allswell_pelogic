import os from "node:os";
import { UPLOAD_PATH } from "./contract";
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
  const hosts = Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal)
    .map((a) => a!.address);
  const lines = [
    `Allswell ground station — ${config.demo ? "DEMO (sample photos only, separate store)" : "live"}`,
    `  roster       ${config.roster.length ? config.roster.map((r) => `${r.callsign} (system id ${r.systemId})`).join(", ") : "not set (WALL_DRONES): a tile appears for each aircraft that uploads"}`,
  ];
  if (port) {
    for (const host of hosts.length ? hosts : ["localhost"]) {
      lines.push(`  wall         http://${host}:${port}/`, `  upload URL   http://${host}:${port}${UPLOAD_PATH}   (enter this in Cortex)`);
    }
  }
  for (const line of lines) console.log(`${LOG} ${line}`);
}
