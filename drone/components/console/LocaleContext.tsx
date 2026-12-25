"use client";

import { createContext, useContext } from "react";
import type { Locale } from "@/lib/format";
import { translate, type I18nKey } from "@/lib/i18n";

export interface LocaleCtx {
  locale: Locale;
  t: (key: I18nKey) => string;
}

export const LocaleContext = createContext<LocaleCtx>({
  locale: "zh-TW",
  t: (k) => translate("zh-TW", k),
});

export function useLocale(): LocaleCtx {
  return useContext(LocaleContext);
}

export function makeLocaleCtx(locale: Locale): LocaleCtx {
  return {
    locale,
    t: (k) => translate(locale, k),
  };
}
