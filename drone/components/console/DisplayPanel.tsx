"use client";

import { SCALE_MAX, SCALE_MIN, SCALE_STEP, type WallSettings } from "@/hooks/useWallSettings";
import { useLocale } from "./LocaleContext";

interface Props {
  settings: WallSettings;
  /** Scale in effect right now — the fitted one while `settings.scale` is automatic */
  scale: number;
  onChange: (patch: Partial<WallSettings>) => void;
}

/** How this screen shows the wall. Nothing here filters or alters the photos themselves. */
export function DisplayPanel({ settings, scale, onChange }: Props) {
  const { t } = useLocale();
  const step = (dir: 1 | -1) => onChange({ scale: Math.round((scale + dir * SCALE_STEP) * 10) / 10 });

  return (
    <section className="p-3">
      <h2 className="panel-title mb-2">{t("display")}</h2>
      <div className="flex flex-col gap-2 text-xs">
        <Field label={t("layout")}>
          <div className="seg" role="group" aria-label={t("layout")}>
            <button type="button" aria-pressed={settings.layout === "grid"} onClick={() => onChange({ layout: "grid" })}>
              {t("layout_grid")}
            </button>
            <button type="button" aria-pressed={settings.layout === "focus"} onClick={() => onChange({ layout: "focus" })}>
              {t("layout_focus")}
            </button>
          </div>
        </Field>
        {settings.layout === "focus" && (
          <label className="flex cursor-pointer items-center gap-2 text-muted hover:text-text">
            <input type="checkbox" checked={settings.followNewest} onChange={(e) => onChange({ followNewest: e.target.checked })} className="h-3.5 w-3.5 accent-accent" />
            {t("followNewest")}
          </label>
        )}
        <Field label={`${t("textSize")} ${Math.round(scale * 100)}%`}>
          <div className="seg" role="group" aria-label={t("textSize")}>
            <button type="button" onClick={() => step(-1)} disabled={scale <= SCALE_MIN} aria-label={`${t("textSize")} −`}>
              A−
            </button>
            <button type="button" aria-pressed={settings.scale === null} onClick={() => onChange({ scale: null })}>
              {t("auto")}
            </button>
            <button type="button" onClick={() => step(1)} disabled={scale >= SCALE_MAX} aria-label={`${t("textSize")} +`}>
              A+
            </button>
          </div>
        </Field>
      </div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-2xs text-dim">{label}</span>
      {children}
    </div>
  );
}
