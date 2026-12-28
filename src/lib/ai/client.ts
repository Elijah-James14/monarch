import {
  GoogleGenAI,
  type Content,
  type FunctionCall,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";
import { requireConfiguredGeminiModels } from "@/lib/config/ai-models";

export const AI_MODEL_TIMEOUT_MS = 25_000;

export type GeminiErrorCategory =
  | "timeout"
  | "transient_provider"
  | "non_retryable";

export interface GeminiRawResponse {
  text?: string;
  functionCalls?: FunctionCall[];
  modelContent?: Content;
  finishReason?: string;
  textPartCount?: number;
}

export interface GeminiModelInvokeParams {
  model: string;
  contents: Content[];
  config: GenerateContentConfig;
  timeoutMs: number;
  onTextDelta?: (delta: string) => void;
  abortSignal?: AbortSignal;
}

export type GeminiModelInvoker = (
  params: GeminiModelInvokeParams
) => Promise<GeminiRawResponse>;

export function extractNonThoughtTextFromParts(
  parts: readonly Part[] | undefined
): { text: string | undefined; textPartCount: number } {
  if (!parts || parts.length === 0) {
    return { text: undefined, textPartCount: 0 };
  }
  const segments: string[] = [];
  for (const part of parts) {
    if (part.thought === true) continue;
    if (typeof part.text === "string" && part.text.length > 0) {
      segments.push(part.text);
    }
  }
  if (segments.length === 0) {
    return { text: undefined, textPartCount: 0 };
  }
  return {
    text: segments.join(""),
    textPartCount: segments.length,
  };
}

export function isStreamAbortError(err: unknown): boolean {
  return err instanceof Error && err.message === "MONARCH_STREAM_ABORTED";
}

export function classifyGeminiError(err: unknown): {
  category: GeminiErrorCategory;
  httpStatus: number | null;
  safeMessage: string;
} {
  if (isStreamAbortError(err)) {
    return {
      category: "non_retryable",
      httpStatus: 499,
      safeMessage: "Analysis stream cancelled.",
    };
  }

  const rawMessage = err instanceof Error ? err.message : String(err ?? "");
  const status =
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    typeof (err as { status?: unknown }).status === "number"
      ? (err as { status: number }).status
      : null;

  const isTimeout =
    (err instanceof Error &&
      (err.name === "AbortError" || err.name === "TimeoutError")) ||
    /MONARCH_MODEL_TIMEOUT|timed out|timeout|ETIMEDOUT|DEADLINE_EXCEEDED/i.test(
      rawMessage
    );

  if (isTimeout) {
    return {
      category: "timeout",
      httpStatus: 504,
      safeMessage: "The AI model did not respond within the timeout window.",
    };
  }

  // Authentication / authorization / invalid argument errors MUST NOT fallback
  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    /INVALID_ARGUMENT|PERMISSION_DENIED|UNAUTHENTICATED|API key not valid|SAFETY/i.test(
      rawMessage
    )
  ) {
    return {
      category: "non_retryable",
      httpStatus: status,
      safeMessage:
        status === 401 || status === 403 || /API key/i.test(rawMessage)
          ? "AI provider authentication failed. Verify server Gemini credentials."
          : "The AI provider rejected the request configuration.",
    };
  }

  if (status === 429 || /429|RESOURCE_EXHAUSTED/i.test(rawMessage)) {
    return {
      category: "transient_provider",
      httpStatus: 429,
      safeMessage:
        "The AI provider request quota is temporarily exhausted. Please try again later.",
    };
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /500|502|503|504|UNAVAILABLE|INTERNAL|ECONNRESET|fetch failed/i.test(
      rawMessage
    )
  ) {
    return {
      category: "transient_provider",
      httpStatus: status ?? 503,
      safeMessage:
        "The AI provider is temporarily overloaded or unavailable. Please retry in a moment.",
    };
  }

  return {
    category: "non_retryable",
    httpStatus: status,
    safeMessage: "Unable to complete AI narrative synthesis right now.",
  };
}

/**
 * Creates a strictly server-side `@google/genai` model invoker bound to the configured
 * Google AI Studio API key without exposing credentials to browser code or errors.
 */
export function createServerGeminiInvoker(apiKey?: string): {
  primaryModel: string;
  fallbackModel?: string;
  invoke: GeminiModelInvoker;
} {
  if (typeof window !== "undefined") {
    throw new Error("createServerGeminiInvoker must never execute client-side.");
  }

  const configured = requireConfiguredGeminiModels();
  const resolvedKey = apiKey ?? configured.apiKey;
  const ai = new GoogleGenAI({ apiKey: resolvedKey });

  const createAbortError = (): Error => {
    const err = new Error("MONARCH_STREAM_ABORTED");
    err.name = "AbortError";
    return err;
  };

  const invoke: GeminiModelInvoker = async ({
    model,
    contents,
    config,
    timeoutMs,
    onTextDelta,
    abortSignal,
  }) => {
    if (abortSignal?.aborted) {
      throw createAbortError();
    }

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abortedByCaller = false;
    let onExternalAbort: (() => void) | undefined;

    const timeoutOrAbortPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("MONARCH_MODEL_TIMEOUT"));
        controller.abort();
      }, timeoutMs);

      if (abortSignal) {
        onExternalAbort = () => {
          abortedByCaller = true;
          reject(createAbortError());
          controller.abort();
        };
        abortSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    });

    try {
      if (onTextDelta) {
        const streamWork = async (): Promise<GeminiRawResponse> => {
          const stream = await ai.models.generateContentStream({
            model,
            contents,
            config: {
              ...config,
              abortSignal: controller.signal,
            },
          });

          const collectedParts: NonNullable<Content["parts"]> = [];
          const collectedFunctionCalls: NonNullable<
            GeminiRawResponse["functionCalls"]
          > = [];
          let modelRole: string | undefined;
          let finishReason: string | undefined;
          let fallbackStreamText = "";

          for await (const chunk of stream) {
            if (abortedByCaller) {
              throw createAbortError();
            }

            const candidate = chunk.candidates?.[0];
            if (candidate?.finishReason !== undefined) {
              finishReason = String(candidate.finishReason);
            }

            const chunkContent = candidate?.content;
            if (chunkContent?.role && !modelRole) {
              modelRole = chunkContent.role;
            }

            const chunkParts = chunkContent?.parts;
            if (Array.isArray(chunkParts) && chunkParts.length > 0) {
              for (const part of chunkParts) {
                collectedParts.push(part);
              }
              const chunkExtracted = extractNonThoughtTextFromParts(chunkParts);
              if (chunkExtracted.text) {
                onTextDelta(chunkExtracted.text);
              }
            } else if (!(chunk.functionCalls && chunk.functionCalls.length > 0)) {
              const directText = chunk.text;
              if (typeof directText === "string" && directText.length > 0) {
                fallbackStreamText += directText;
                onTextDelta(directText);
              }
            }

            if (chunk.functionCalls && chunk.functionCalls.length > 0) {
              collectedFunctionCalls.push(...chunk.functionCalls);
            }
          }

          if (abortedByCaller) {
            throw createAbortError();
          }

          const modelContent: Content | undefined =
            collectedParts.length > 0
              ? {
                  role: modelRole ?? "model",
                  parts: collectedParts,
                }
              : modelRole
                ? { role: modelRole, parts: [] }
                : undefined;

          if (collectedFunctionCalls.length > 0) {
            return {
              text: undefined,
              functionCalls: collectedFunctionCalls,
              modelContent,
              finishReason,
              textPartCount: 0,
            };
          }

          const extracted = extractNonThoughtTextFromParts(
            collectedParts.length > 0 ? collectedParts : undefined
          );
          const fallbackText =
            extracted.text !== undefined
              ? extracted.text
              : collectedParts.length > 0
                ? undefined
                : fallbackStreamText || undefined;

          return {
            text: fallbackText,
            functionCalls: undefined,
            modelContent,
            finishReason,
            textPartCount:
              extracted.textPartCount > 0
                ? extracted.textPartCount
                : fallbackText
                  ? 1
                  : 0,
          };
        };

        const workPromise = streamWork();
        workPromise.catch(() => {});
        return await Promise.race([workPromise, timeoutOrAbortPromise]);
      }

      const singleWork = ai.models.generateContent({
        model,
        contents,
        config: {
          ...config,
          abortSignal: controller.signal,
        },
      });
      singleWork.catch(() => {});

      const response = await Promise.race([singleWork, timeoutOrAbortPromise]);

      const candidate = response.candidates?.[0];
      const functionCalls = response.functionCalls;
      const finishReason =
        candidate?.finishReason !== undefined
          ? String(candidate.finishReason)
          : undefined;

      if (functionCalls && functionCalls.length > 0) {
        return {
          text: undefined,
          functionCalls,
          modelContent: candidate?.content,
          finishReason,
          textPartCount: 0,
        };
      }

      const extracted = extractNonThoughtTextFromParts(candidate?.content?.parts);
      const fallbackText =
        extracted.text !== undefined
          ? extracted.text
          : candidate?.content?.parts
            ? undefined
            : response.text;

      return {
        text: fallbackText,
        functionCalls,
        modelContent: candidate?.content,
        finishReason,
        textPartCount:
          extracted.textPartCount > 0
            ? extracted.textPartCount
            : fallbackText
              ? 1
              : 0,
      };
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      if (abortSignal && onExternalAbort) {
        abortSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  };

  return {
    primaryModel: configured.primaryModel,
    fallbackModel: configured.fallbackModel,
    invoke,
  };
}
