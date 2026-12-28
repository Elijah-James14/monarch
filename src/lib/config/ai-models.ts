import { getAiGeminiEnv, loadRuntimeEnv } from "@/lib/config/env";

export interface ConfiguredGeminiModels {
  configured: boolean;
  primaryModel: string | null;
  fallbackModel: string | null;
  missingKeys: string[];
}

/**
 * Resolves configurable server-side Gemini model identifiers from environment variables.
 * Never hardcodes an assumed model ID or executes in client bundles.
 */
export function resolveConfiguredGeminiModels(): ConfiguredGeminiModels {
  if (typeof window !== "undefined") {
    throw new Error("resolveConfiguredGeminiModels must run strictly server-side.");
  }

  loadRuntimeEnv();
  const missingKeys: string[] = [];
  if (!process.env.GEMINI_API_KEY?.trim()) missingKeys.push("GEMINI_API_KEY");
  if (!process.env.GEMINI_MODEL?.trim()) missingKeys.push("GEMINI_MODEL");

  const primaryModel = process.env.GEMINI_MODEL?.trim() || null;
  const fallbackModel = process.env.GEMINI_FALLBACK_MODEL?.trim() || null;

  return {
    configured: missingKeys.length === 0,
    primaryModel,
    fallbackModel,
    missingKeys,
  };
}

/** Returns validated Gemini model settings for Stage 3+ runtime invocation. */
export function requireConfiguredGeminiModels(): {
  apiKey: string;
  primaryModel: string;
  fallbackModel?: string;
} {
  const parsed = getAiGeminiEnv();
  return {
    apiKey: parsed.GEMINI_API_KEY,
    primaryModel: parsed.GEMINI_MODEL,
    fallbackModel: parsed.GEMINI_FALLBACK_MODEL,
  };
}
