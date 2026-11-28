import { HttpError } from "./errors.js";

export const defaultGeminiTimeoutMs = 120_000;

export function createGeminiClient({
  apiKey,
  fetchImpl = globalThis.fetch,
  timeout = defaultGeminiTimeoutMs,
}) {
  return {
    async generateContent(model, body) {
      const startedAt = performance.now();
      const signal = AbortSignal.timeout(timeout);
      try {
        const response = await fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify(body),
            signal,
          },
        );
        if (!response.ok) {
          const error = new Error("Gemini request failed.");
          error.name = "GeminiError";
          error.status = response.status;
          error.upstreamStatus = response.status;
          throw error;
        }
        return await response.json();
      } catch (error) {
        if (
          signal.aborted ||
          error.name === "TimeoutError" ||
          error.name === "AbortError" ||
          error.status === 504
        ) {
          throw Object.assign(
            new HttpError(504, "GENERATION_TIMEOUT", "Generation timed out. Please retry."),
            {
              timeoutSource: error.status === 504 ? "gemini_http_504" : "gemini_request_timeout",
              upstreamStatus: error.upstreamStatus,
              timeoutMs: timeout,
              elapsedMs: Math.round(performance.now() - startedAt),
            },
          );
        }
        if (error instanceof TypeError) {
          const networkCode = error.cause?.code;
          throw Object.assign(
            new HttpError(502, "UPSTREAM_ERROR", "The generation service could not complete the request."),
            {
              upstreamFailure: "gemini_transport",
              networkCode: typeof networkCode === "string" && /^[A-Z0-9_]{1,64}$/.test(networkCode)
                ? networkCode
                : undefined,
            },
          );
        }
        if (error instanceof SyntaxError) {
          throw Object.assign(
            new HttpError(502, "UPSTREAM_ERROR", "The generation service could not complete the request."),
            { upstreamFailure: "gemini_invalid_json" },
          );
        }
        throw error;
      }
    },
  };
}

export function readGeminiJson(response, messages) {
  const candidate = response.candidates?.[0];
  const refused =
    Boolean(response.promptFeedback?.blockReason) ||
    [
      "SAFETY",
      "RECITATION",
      "BLOCKLIST",
      "PROHIBITED_CONTENT",
      "SPII",
      "IMAGE_SAFETY",
    ].includes(candidate?.finishReason);
  if (refused) {
    throw new HttpError(
      422,
      "GENERATION_REFUSED",
      messages.refused,
    );
  }
  if (candidate?.finishReason !== "STOP") {
    throw new HttpError(
      502,
      "GENERATION_INCOMPLETE",
      messages.incomplete,
    );
  }
  let data;
  try {
    data = JSON.parse(
      candidate.content?.parts
        ?.filter((part) => !part.thought && typeof part.text === "string")
        .map((part) => part.text)
        .join("") || "",
    );
  } catch {
    throw new HttpError(
      502,
      "INVALID_GENERATION",
      messages.invalid,
    );
  }
  return data;
}
