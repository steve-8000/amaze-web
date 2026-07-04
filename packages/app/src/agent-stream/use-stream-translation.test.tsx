/**
 * @vitest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useSessionStore, type DaemonServerInfo } from "@/stores/session-store";
import { useStreamTranslation } from "./use-stream-translation";

const i18nState = vi.hoisted(() => ({ language: "ko" }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: {
      language: i18nState.language,
      resolvedLanguage: i18nState.language,
    },
  }),
}));

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return { promise, resolve };
}

function seedSession(serverId: string, supportsTranslation: boolean): void {
  const store = useSessionStore.getState();
  store.initializeSession(serverId, null as unknown as DaemonClient);
  store.updateSessionServerInfo(serverId, {
    serverId,
    hostname: null,
    version: null,
    ...(supportsTranslation ? { features: { streamTranslation: true } } : {}),
  } as DaemonServerInfo);
}

afterEach(() => {
  useSessionStore.setState((state) => ({ ...state, sessions: {} }));
  i18nState.language = "ko";
});

describe("useStreamTranslation", () => {
  it.each([
    ["thinking", "thinking"],
    ["irc", "IRC"],
  ] as const)(
    "translates %s text for Korean locale and caches repeated text",
    async (context, label) => {
      i18nState.language = "ko";
      const serverId = `server-${context}`;
      const sourceText = `${context}-source-2026-07-03`;
      const translatedText = `${label} translated`;
      const deferred = createDeferred<{ translatedText: string }>();
      const translateText = vi.fn(() => deferred.promise);
      const client = { translateText } as unknown as DaemonClient;

      seedSession(serverId, true);

      const { result } = renderHook(() =>
        useStreamTranslation({
          client,
          serverId,
          text: sourceText,
          context,
          enabled: true,
        }),
      );

      expect(result.current).toBe(sourceText);
      expect(translateText).toHaveBeenCalledTimes(1);
      expect(translateText).toHaveBeenCalledWith({
        text: sourceText,
        sourceLocale: "auto",
        targetLocale: "ko",
        context,
      });

      await act(async () => {
        deferred.resolve({ translatedText });
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(result.current).toBe(translatedText);
      });

      const { result: cachedResult } = renderHook(() =>
        useStreamTranslation({
          client,
          serverId,
          text: sourceText,
          context,
          enabled: true,
        }),
      );

      expect(cachedResult.current).toBe(translatedText);
      expect(translateText).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["the item is disabled", "ko", true, false],
    ["the server feature is missing", "ko", false, true],
    ["the locale is not Korean", "en-US", true, true],
  ] as const)("keeps the original text when %s", (_, language, supportsTranslation, enabled) => {
    i18nState.language = language;
    const serverId = `server-${language}-${supportsTranslation ? "on" : "off"}-${enabled ? "enabled" : "disabled"}`;
    const sourceText = `no-translate-${language}-${supportsTranslation ? "feature" : "missing"}-${enabled ? "enabled" : "disabled"}`;
    const translateText = vi.fn();
    const client = { translateText } as unknown as DaemonClient;

    seedSession(serverId, supportsTranslation);

    const { result } = renderHook(() =>
      useStreamTranslation({
        client,
        serverId,
        text: sourceText,
        context: "thinking",
        enabled,
      }),
    );

    expect(result.current).toBe(sourceText);
    expect(translateText).not.toHaveBeenCalled();
  });
});
