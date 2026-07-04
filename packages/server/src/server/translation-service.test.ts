import { describe, expect, test, vi } from "vitest";

import { StreamTranslationService, isStreamTranslationEnabled } from "./translation-service.js";

function createEnabledEnv(
  overrides: NodeJS.ProcessEnv = {} as NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  return {
    PASEO_TRANSLATION_ENABLED: "true",
    PASEO_GOOGLE_TRANSLATE_API_KEY: "sk-test",
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function createResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("stream translation enablement", () => {
  test("requires the feature flag and Google API key", () => {
    expect(isStreamTranslationEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isStreamTranslationEnabled({
        PASEO_TRANSLATION_ENABLED: "true",
      } as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(
      isStreamTranslationEnabled({
        PASEO_TRANSLATION_ENABLED: "true",
        PASEO_GOOGLE_TRANSLATE_API_KEY: "   ",
      } as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(
      isStreamTranslationEnabled({
        PASEO_TRANSLATION_ENABLED: "true",
        PASEO_GOOGLE_TRANSLATE_API_KEY: "sk-test",
      } as NodeJS.ProcessEnv),
    ).toBe(true);
  });
});

describe("stream translation service", () => {
  test("posts the Google request and maps the translated response", async () => {
    const fetchMock = vi.fn(async () =>
      createResponse({
        data: {
          translations: [
            {
              translatedText: "Bonjour &amp; salut",
              detectedSourceLanguage: "en",
            },
          ],
        },
      }),
    );
    const service = new StreamTranslationService({
      env: createEnabledEnv({ PASEO_GOOGLE_TRANSLATE_API_KEY: "sk+test" }),
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await service.translate({
      text: "Hello",
      sourceLocale: "fr",
      targetLocale: "ko",
      context: "thinking",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://translation.googleapis.com/language/translate/v2?key=sk%2Btest",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
    );
    const requestInit = fetchMock.mock.calls[0]?.[1];
    if (!requestInit || typeof requestInit.body !== "string") {
      throw new Error("Expected JSON request body");
    }
    expect(JSON.parse(requestInit.body)).toEqual({
      q: "Hello",
      source: "fr",
      target: "ko",
      format: "text",
    });
    expect(result).toEqual({
      translatedText: "Bonjour & salut",
      sourceLocale: "en",
      targetLocale: "ko",
      provider: "google",
      cacheHit: false,
    });
  });

  test("returns a cached translation on duplicate source text", async () => {
    const fetchMock = vi.fn(async () =>
      createResponse({
        data: {
          translations: [
            {
              translatedText: "안녕",
              detectedSourceLanguage: "en",
            },
          ],
        },
      }),
    );
    const service = new StreamTranslationService({
      env: createEnabledEnv(),
      fetch: fetchMock as unknown as typeof fetch,
    });

    const input = {
      text: "Hello",
      sourceLocale: "fr",
      targetLocale: "ko" as const,
      context: "irc" as const,
    };

    const first = await service.translate(input);
    const second = await service.translate(input);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual({
      translatedText: "안녕",
      sourceLocale: "en",
      targetLocale: "ko",
      provider: "google",
      cacheHit: false,
    });
    expect(second).toEqual({
      translatedText: "안녕",
      sourceLocale: "en",
      targetLocale: "ko",
      provider: "google",
      cacheHit: true,
    });
  });

  test("rejects when translation is disabled before contacting Google", async () => {
    const fetchMock = vi.fn(async () =>
      createResponse({
        data: {
          translations: [
            {
              translatedText: "ignored",
            },
          ],
        },
      }),
    );
    const service = new StreamTranslationService({
      env: {
        PASEO_TRANSLATION_ENABLED: "false",
        PASEO_GOOGLE_TRANSLATE_API_KEY: "sk-test",
      } as NodeJS.ProcessEnv,
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(
      service.translate({
        text: "Hello",
        sourceLocale: "en",
        targetLocale: "ko",
        context: "thinking",
      }),
    ).rejects.toThrow("Stream translation is not configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
