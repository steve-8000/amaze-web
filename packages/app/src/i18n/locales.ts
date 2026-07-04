export type SupportedLocale = "en" | "ko";
export type AppLanguage = "system" | SupportedLocale;

export interface LanguageOption {
  value: AppLanguage;
  labelKey: string;
}

export const DEFAULT_LOCALE: SupportedLocale = "en";

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { value: "system", labelKey: "settings.general.language.options.system" },
  { value: "en", labelKey: "settings.general.language.options.en" },
  { value: "ko", labelKey: "settings.general.language.options.ko" },
];

const SUPPORTED_LANGUAGES: Record<AppLanguage, true> = {
  system: true,
  en: true,
  ko: true,
};
const LANGUAGE_NATIVE_NAMES: Record<SupportedLocale, string> = {
  en: "English",
  ko: "한국어",
};
const LANGUAGE_NAMES_BY_LOCALE: Record<SupportedLocale, Record<SupportedLocale, string>> = {
  en: {
    en: "English",
    ko: "Korean",
  },
  ko: {
    en: "영어",
    ko: "한국어",
  },
};

export function parseAppLanguage(value: unknown): AppLanguage | null {
  return typeof value === "string" && SUPPORTED_LANGUAGES[value as AppLanguage]
    ? (value as AppLanguage)
    : null;
}

export function formatLanguageOptionLabel(
  option: LanguageOption,
  activeLocale: SupportedLocale,
  systemLabel: string,
): string {
  if (option.value === "system") {
    return systemLabel;
  }

  const nativeName = LANGUAGE_NATIVE_NAMES[option.value];
  const activeLanguageName = LANGUAGE_NAMES_BY_LOCALE[activeLocale][option.value];
  if (nativeName === activeLanguageName) {
    return nativeName;
  }

  return `${nativeName} - ${activeLanguageName}`;
}

export function resolveSupportedLocale(
  language: AppLanguage,
  systemLocales: readonly string[],
): SupportedLocale {
  if (language !== "system") {
    return language;
  }

  for (const locale of systemLocales) {
    const normalized = locale.toLowerCase();
    if (normalized === "en" || normalized.startsWith("en-")) {
      return "en";
    }
    if (normalized === "ko" || normalized.startsWith("ko-")) {
      return "ko";
    }
  }

  return DEFAULT_LOCALE;
}
