export type Locale = "zh-TW" | "en";

/** DD°MM.mmm' H — the notation mariners actually read off a plotter. */
export function formatLat(lat: number, decimals = 3): string {
  const h = lat >= 0 ? "N" : "S";
  const a = Math.abs(lat);
  const d = Math.floor(a);
  const m = (a - d) * 60;
  return `${d.toString().padStart(2, "0")}°${m.toFixed(decimals).padStart(3 + decimals, "0")}′${h}`;
}

export function formatLon(lon: number, decimals = 3): string {
  const h = lon >= 0 ? "E" : "W";
  const a = Math.abs(lon);
  const d = Math.floor(a);
  const m = (a - d) * 60;
  return `${d.toString().padStart(3, "0")}°${m.toFixed(decimals).padStart(3 + decimals, "0")}′${h}`;
}

export function formatBearing(deg: number): string {
  return `${Math.round(((deg % 360) + 360) % 360)
    .toString()
    .padStart(3, "0")}°`;
}

/** Relative age like "4m", "1h 12m" — compact for tiles and lists. */
export function formatAgeShort(ageMs: number, locale: Locale): string {
  const s = Math.max(0, Math.floor(ageMs / 1000));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (locale === "zh-TW") {
    if (s < 60) return `${s}秒`;
    if (m < 60) return `${m}分`;
    if (h < 48) return `${h}時${(m % 60).toString().padStart(2, "0")}分`;
    return `${d}天`;
  }
  if (s < 60) return `${s}s`;
  if (m < 60) return `${m}m`;
  if (h < 48) return `${h}h ${(m % 60).toString().padStart(2, "0")}m`;
  return `${d}d`;
}

/** One unit only — "42s", "7m", "3h", "2d" — for labels with no room to spare, such as under a thumbnail. */
export function formatAgeCoarse(ageMs: number, locale: Locale): string {
  const s = Math.max(0, Math.floor(ageMs / 1000));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const [sec, min, hour, day] = locale === "zh-TW" ? ["秒", "分", "時", "天"] : ["s", "m", "h", "d"];
  if (s < 60) return `${s}${sec}`;
  if (m < 60) return `${m}${min}`;
  if (h < 48) return `${h}${hour}`;
  return `${Math.floor(h / 24)}${day}`;
}

/** Sentence form like "12 min ago" / "12 分鐘前". */
export function formatAgeLong(ageMs: number, locale: Locale): string {
  const s = Math.max(0, Math.floor(ageMs / 1000));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (locale === "zh-TW") {
    if (s < 60) return `${s} 秒前`;
    if (m < 60) return `${m} 分鐘前`;
    if (h < 48) return `${h} 小時 ${m % 60} 分前`;
    return `${d} 天前`;
  }
  if (s < 60) return `${s} sec ago`;
  if (m < 60) return `${m} min ago`;
  if (h < 48) return `${h} h ${m % 60} min ago`;
  return `${d} days ago`;
}

export function formatClock(epochMs: number, tzOffsetHours: number): string {
  const d = new Date(epochMs + tzOffsetHours * 3600_000);
  return `${d.getUTCHours().toString().padStart(2, "0")}:${d
    .getUTCMinutes()
    .toString()
    .padStart(2, "0")}:${d.getUTCSeconds().toString().padStart(2, "0")}`;
}

export function formatDateUTC(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getUTCFullYear()}-${(d.getUTCMonth() + 1).toString().padStart(2, "0")}-${d
    .getUTCDate()
    .toString()
    .padStart(2, "0")}`;
}

export function formatTimeUTC(epochMs: number, withSeconds = true): string {
  const d = new Date(epochMs);
  const hm = `${d.getUTCHours().toString().padStart(2, "0")}:${d.getUTCMinutes().toString().padStart(2, "0")}`;
  return withSeconds ? `${hm}:${d.getUTCSeconds().toString().padStart(2, "0")}Z` : `${hm}Z`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

/** A duration such as the time a photo took to reach the ground: "0.8 s", "42 s", "3 min", "2 h 05 min". */
export function formatDuration(ms: number): string {
  const s = Math.abs(ms) / 1000;
  if (s < 10) return `${s.toFixed(1)} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${(m % 60).toString().padStart(2, "0")} min`;
}
