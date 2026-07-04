import type pino from "pino";

const ENABLED_ENV = "PASEO_TRANSLATION_ENABLED";
const GOOGLE_API_KEY_ENV = "PASEO_GOOGLE_TRANSLATE_API_KEY";
const GOOGLE_ENDPOINT = "https://translation.googleapis.com/language/translate/v2";
const MAX_TEXT_CHARS = 10_000;

export type StreamTranslationContext = "thinking" | "irc";

export interface StreamTranslationInput {
  text: string;
  sourceLocale: string;
  targetLocale: "ko";
  context: StreamTranslationContext;
}

export interface StreamTranslationResult {
  translatedText: string;
  sourceLocale: string | null;
  targetLocale: "ko";
  provider: "google";
  cacheHit: boolean;
}

interface GoogleTranslateResponse {
  data?: {
    translations?: Array<{
      translatedText?: unknown;
      detectedSourceLanguage?: unknown;
    }>;
  };
  error?: {
    message?: unknown;
  };
}

export function isStreamTranslationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[ENABLED_ENV] === "true" && Boolean(env[GOOGLE_API_KEY_ENV]?.trim());
}

function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function normalizeSourceLocale(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed !== "auto" ? trimmed : null;
}

function cacheKey(input: StreamTranslationInput): string {
  return [input.context, input.sourceLocale, input.targetLocale, input.text].join("\u0000");
}

function readGoogleTranslatedText(payload: GoogleTranslateResponse | null): {
  translatedText: string;
  detectedSourceLanguage: string | null;
} {
  const translation = payload?.data?.translations?.[0];
  if (typeof translation?.translatedText !== "string" || !translation.translatedText.trim()) {
    throw new Error("Google translation response did not include translated text");
  }
  return {
    translatedText: translation.translatedText,
    detectedSourceLanguage:
      typeof translation.detectedSourceLanguage === "string"
        ? translation.detectedSourceLanguage
        : null,
  };
}

export class StreamTranslationService {
  private readonly cache = new Map<string, StreamTranslationResult>();

  constructor(
    private readonly options: {
      env?: NodeJS.ProcessEnv;
      fetch?: typeof fetch;
      logger?: pino.Logger;
    } = {},
  ) {}

  async translate(input: StreamTranslationInput): Promise<StreamTranslationResult> {
    const text = input.text.trim();
    if (!text) {
      throw new Error("Translation text is empty");
    }
    if (text.length > MAX_TEXT_CHARS) {
      throw new Error(`Translation text exceeds ${MAX_TEXT_CHARS} characters`);
    }

    const env = this.options.env ?? process.env;
    if (!isStreamTranslationEnabled(env)) {
      throw new Error("Stream translation is not configured");
    }

    const key = cacheKey({ ...input, text });
    const cached = this.cache.get(key);
    if (cached) {
      return { ...cached, cacheHit: true };
    }

    const apiKey = env[GOOGLE_API_KEY_ENV]?.trim();
    if (!apiKey) {
      throw new Error("Google translation API key is missing");
    }

    const fetchImpl = this.options.fetch ?? fetch;
    const body: Record<string, string> = {
      q: text,
      target: input.targetLocale,
      format: "text",
    };
    const sourceLocale = normalizeSourceLocale(input.sourceLocale);
    if (sourceLocale) {
      body.source = sourceLocale;
    }

    const response = await fetchImpl(`${GOOGLE_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    const payload = (await response.json().catch(() => null)) as GoogleTranslateResponse | null;
    if (!response.ok) {
      throw new Error(
        typeof payload?.error?.message === "string"
          ? payload.error.message
          : `Google translation failed with HTTP ${response.status}`,
      );
    }

    const translation = readGoogleTranslatedText(payload);

    const result: StreamTranslationResult = {
      translatedText: decodeHtmlEntities(translation.translatedText),
      sourceLocale: translation.detectedSourceLanguage ?? sourceLocale,
      targetLocale: input.targetLocale,
      provider: "google",
      cacheHit: false,
    };
    this.cache.set(key, result);
    this.options.logger?.debug(
      {
        context: input.context,
        targetLocale: input.targetLocale,
        sourceLocale: result.sourceLocale,
      },
      "stream.translation.completed",
    );
    return result;
  }
}
