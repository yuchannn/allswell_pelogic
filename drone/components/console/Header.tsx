"use client";

import type { Locale } from "@/lib/format";
import { formatClock } from "@/lib/format";
import { Logo } from "./Logo";
import { useLocale } from "./LocaleContext";

interface Props {
  /** Ground-station clock */
  now: number;
  /** Photos that reached the ground station in the last few minutes */
  newCount: number;
  onLocale: (l: Locale) => void;
}

/** "UTC+8", "UTC−3:30" — the zone this screen's local clock is in. */
function zoneLabel(offsetHours: number): string {
  const sign = offsetHours < 0 ? "−" : "+";
  const abs = Math.abs(offsetHours);
  const h = Math.floor(abs);
  const m = Math.round((abs - h) * 60);
  return `UTC${sign}${h}${m ? `:${m.toString().padStart(2, "0")}` : ""}`;
}

export function Header({ now, newCount, onLocale }: Props) {
  const { t, locale } = useLocale();
  const localOffsetHours = -new Date(now).getTimezoneOffset() / 60;
  return (
    // Secondary items drop out as the text grows (container queries), so nothing ever wraps or overlaps.
    <header className="@container flex h-14 shrink-0 items-center justify-between gap-4 overflow-hidden border-b border-line bg-panel px-4 whitespace-nowrap">
      <div className="flex min-w-0 items-center gap-5">
        <Logo />
        <div className="hidden h-7 w-px shrink-0 bg-line-2 @5xl:block" />
        <div className="hidden min-w-0 leading-tight @5xl:block">
          <div className="text-base font-semibold text-text">
            {t("appTitle")}
            <span className="ml-2 text-xs font-normal text-muted">{locale === "zh-TW" ? "Aerial Fish Spotting" : "空中魚探"}</span>
          </div>
          <div className="text-xs text-dim">{t("appSubtitle")}</div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-5">
        {newCount > 0 && (
          <div className="hidden items-center gap-2 rounded-md border border-accent/40 bg-accent/10 px-2.5 py-1 @3xl:flex">
            <span className="blink inline-block h-2 w-2 rounded-full bg-accent" />
            <span className="readout text-sm font-semibold text-accent">
              {newCount} {t("newPhotos")}
            </span>
          </div>
        )}

        <div className="readout flex items-center gap-4 text-sm">
          <Clock label={t("utc")} value={formatClock(now, 0)} primary />
          <span className="hidden @4xl:block">
            <Clock label={`${t("localTime")} ${zoneLabel(localOffsetHours)}`} value={formatClock(now, localOffsetHours).slice(0, 5)} />
          </span>
        </div>

        <div className="seg" role="group" aria-label={t("language")}>
          <button type="button" aria-pressed={locale === "zh-TW"} onClick={() => onLocale("zh-TW")}>
            繁中
          </button>
          <button type="button" aria-pressed={locale === "en"} onClick={() => onLocale("en")}>
            EN
          </button>
        </div>
      </div>
    </header>
  );
}

function Clock({ label, value, primary = false }: { label: string; value: string; primary?: boolean }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="text-2xs tracking-wider text-dim">{label}</span>
      <span className={primary ? "text-lg font-semibold text-text" : "text-muted"}>{value}</span>
    </div>
  );
}
