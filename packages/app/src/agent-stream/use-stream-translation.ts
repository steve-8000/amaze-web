import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useSessionStore } from "@/stores/session-store";

type StreamTranslationContext = "thinking" | "irc";

interface UseStreamTranslationInput {
  client: DaemonClient | null;
  serverId: string;
  text: string;
  context: StreamTranslationContext;
  enabled?: boolean;
}

const translationCache = new Map<string, string>();

function getKoreanTargetLocale(language: string | undefined): "ko" | null {
  return language?.toLowerCase().startsWith("ko") ? "ko" : null;
}

function getCacheKey(context: StreamTranslationContext, targetLocale: "ko", text: string): string {
  return `${context}\u0000${targetLocale}\u0000${text}`;
}

export function useStreamTranslation(input: UseStreamTranslationInput): string {
  const { i18n } = useTranslation();
  const supportsTranslation = useSessionStore(
    (state) => state.sessions[input.serverId]?.serverInfo?.features?.streamTranslation === true,
  );
  const targetLocale = getKoreanTargetLocale(i18n.resolvedLanguage ?? i18n.language);
  const sourceText = input.text;
  const trimmedText = sourceText.trim();
  const cacheKey = useMemo(
    () =>
      targetLocale && trimmedText ? getCacheKey(input.context, targetLocale, trimmedText) : null,
    [input.context, targetLocale, trimmedText],
  );
  const [translatedText, setTranslatedText] = useState<string | null>(() =>
    cacheKey ? (translationCache.get(cacheKey) ?? null) : null,
  );

  useEffect(() => {
    if (
      !input.client ||
      !input.enabled ||
      !supportsTranslation ||
      !targetLocale ||
      !trimmedText ||
      !cacheKey
    ) {
      setTranslatedText(null);
      return;
    }

    const cached = translationCache.get(cacheKey);
    if (cached) {
      setTranslatedText(cached);
      return;
    }

    let cancelled = false;
    setTranslatedText(null);
    input.client
      .translateText({
        text: trimmedText,
        sourceLocale: "auto",
        targetLocale,
        context: input.context,
      })
      .then((payload) => {
        if (!cancelled && !payload.error && payload.translatedText?.trim()) {
          translationCache.set(cacheKey, payload.translatedText);
          setTranslatedText(payload.translatedText);
        }
        return undefined;
      })
      .catch(() => {
        if (!cancelled) {
          setTranslatedText(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    cacheKey,
    input.client,
    input.context,
    input.enabled,
    supportsTranslation,
    targetLocale,
    trimmedText,
  ]);

  return translatedText ?? sourceText;
}
