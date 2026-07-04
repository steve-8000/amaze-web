import { describe, expect, it } from "vitest";
import {
  LANGUAGE_OPTIONS,
  formatLanguageOptionLabel,
  parseAppLanguage,
  resolveSupportedLocale,
} from "./locales";

describe("parseAppLanguage", () => {
  it("accepts system and all supported language locales", () => {
    expect(["system", "en", "ko"].map(parseAppLanguage)).toEqual(["system", "en", "ko"]);
  });

  it("returns null for unknown values", () => {
    expect(parseAppLanguage("ja")).toBeNull();
    expect(parseAppLanguage("de")).toBeNull();
    expect(parseAppLanguage(null)).toBeNull();
  });

  it("offers system plus English and Korean", () => {
    expect(LANGUAGE_OPTIONS.map((option) => option.value)).toEqual(["system", "en", "ko"]);
  });
});

describe("formatLanguageOptionLabel", () => {
  it("shows the native language name and English name in English UI", () => {
    const korean = LANGUAGE_OPTIONS.find((option) => option.value === "ko");

    expect(formatLanguageOptionLabel(korean!, "en", "System")).toBe("한국어 - Korean");
  });

  it("shows the native language name and Korean name in Korean UI", () => {
    const english = LANGUAGE_OPTIONS.find((option) => option.value === "en");

    expect(formatLanguageOptionLabel(english!, "ko", "시스템")).toBe("English - 영어");
  });

  it("uses a single label when both language names match", () => {
    const english = LANGUAGE_OPTIONS.find((option) => option.value === "en");
    const korean = LANGUAGE_OPTIONS.find((option) => option.value === "ko");

    expect(formatLanguageOptionLabel(english!, "en", "System")).toBe("English");
    expect(formatLanguageOptionLabel(korean!, "ko", "시스템")).toBe("한국어");
  });

  it("uses the active-language name for System", () => {
    const system = LANGUAGE_OPTIONS.find((option) => option.value === "system");

    expect(formatLanguageOptionLabel(system!, "ko", "시스템")).toBe("시스템");
  });
});

describe("resolveSupportedLocale", () => {
  it("respects explicit language choices", () => {
    expect(resolveSupportedLocale("en", ["ko-KR"])).toBe("en");
    expect(resolveSupportedLocale("ko", ["en-US"])).toBe("ko");
  });

  it.each([
    { systemLocales: ["en-US"], expected: "en" },
    { systemLocales: ["ko-KR"], expected: "ko" },
    { systemLocales: ["ko"], expected: "ko" },
    { systemLocales: ["en-US", "ko-KR"], expected: "en" },
    { systemLocales: ["ko-KR", "en-US"], expected: "ko" },
    { systemLocales: ["ja-JP"], expected: "en" },
    { systemLocales: [], expected: "en" },
  ])("maps system locales %j to %s", ({ systemLocales, expected }) => {
    expect(resolveSupportedLocale("system", systemLocales)).toBe(expected);
  });
});
