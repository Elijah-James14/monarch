import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  getMissingAiServerEnvKeys,
  loadRuntimeEnv,
} from "../../src/lib/config/env";
import { redactSensitiveText } from "../../src/lib/ai/sanitize";
import { resolveConfiguredGeminiModels } from "../../src/lib/config/ai-models";
import { createPgPool } from "../../src/lib/db/client";

function isPlaceholder(val: string | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return (
    trimmed.length === 0 ||
    trimmed.startsWith("PASTE_") ||
    trimmed.includes("your-project-ref") ||
    trimmed.includes("your-supabase-") ||
    trimmed.includes("[YOUR-PASSWORD]") ||
    trimmed.includes("[password]")
  );
}

function classifyKeyFormat(val: string): string {
  if (val.startsWith("sb_publishable_")) return "sb_publishable_* (Supabase publishable key)";
  if (val.startsWith("sb_secret_")) return "sb_secret_* (Supabase secret key)";
  if (val.startsWith("eyJ")) return "eyJ* (Supabase legacy JWT key)";
  return "custom format";
}

function scrubCredentials(text: string): string {
  return redactSensitiveText(text);
}

export async function checkEnvConfiguration(): Promise<boolean> {
  const cwd = process.cwd();
  const envLocalPath = path.join(cwd, ".env.local");
  const gitignorePath = path.join(cwd, ".gitignore");

  console.log("--- MONARCH Environment Verification (Secrets Masked) ---");

  // 1. Check .gitignore excludes .env.local
  const gitignoreText = existsSync(gitignorePath) ? readFileSync(gitignorePath, "utf8") : "";
  const gitignoreLines = gitignoreText.split(/\r?\n/).map((l) => l.trim());
  const isIgnored = gitignoreLines.includes(".env.local");
  console.log(`[${isIgnored ? "OK" : "FAIL"}] .gitignore excludes .env.local`);

  // 2. Check .env.local exists
  const envLocalExists = existsSync(envLocalPath);
  console.log(`[${envLocalExists ? "OK" : "FAIL"}] .env.local exists`);
  if (!envLocalExists) {
    return false;
  }

  loadRuntimeEnv();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const dbUrl = process.env.DATABASE_URL?.trim();

  let allValid = isIgnored && envLocalExists;

  // 3. Validate NEXT_PUBLIC_SUPABASE_URL (no secrets)
  if (!url || isPlaceholder(url)) {
    console.log("[FAIL] NEXT_PUBLIC_SUPABASE_URL is missing or still a placeholder");
    allValid = false;
  } else {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
        console.log("[FAIL] NEXT_PUBLIC_SUPABASE_URL must use https://");
        allValid = false;
      } else {
        console.log(`[OK] NEXT_PUBLIC_SUPABASE_URL configured (host: ${parsed.host})`);
      }
    } catch {
      console.log("[FAIL] NEXT_PUBLIC_SUPABASE_URL is not a valid URL");
      allValid = false;
    }
  }

  // 4. Validate NEXT_PUBLIC_SUPABASE_ANON_KEY (publishable key)
  if (!anonKey || isPlaceholder(anonKey)) {
    console.log("[FAIL] NEXT_PUBLIC_SUPABASE_ANON_KEY is missing or still a placeholder");
    allValid = false;
  } else {
    console.log(
      `[OK] NEXT_PUBLIC_SUPABASE_ANON_KEY configured (${classifyKeyFormat(anonKey)}, length: ${anonKey.length})`
    );
  }

  // 5. Validate SUPABASE_SERVICE_ROLE_KEY (secret key)
  if (!secretKey || isPlaceholder(secretKey)) {
    console.log("[FAIL] SUPABASE_SERVICE_ROLE_KEY is missing or still a placeholder");
    allValid = false;
  } else if (anonKey && secretKey === anonKey) {
    console.log("[FAIL] SUPABASE_SERVICE_ROLE_KEY matches NEXT_PUBLIC_SUPABASE_ANON_KEY — make sure you pasted the Secret key here, not the Publishable key");
    allValid = false;
  } else {
    console.log(
      `[OK] SUPABASE_SERVICE_ROLE_KEY configured (${classifyKeyFormat(secretKey)}, length: ${secretKey.length})`
    );
  }

  // 6. Validate DATABASE_URL format without printing password
  if (!dbUrl || isPlaceholder(dbUrl)) {
    console.log("[FAIL] DATABASE_URL is missing, still a placeholder, or still contains [YOUR-PASSWORD]");
    allValid = false;
  } else {
    try {
      const parsedDb = new URL(dbUrl);
      const isPg = parsedDb.protocol === "postgresql:" || parsedDb.protocol === "postgres:";
      const hasPassword = parsedDb.password.length > 0;
      if (!isPg || !hasPassword) {
        console.log("[FAIL] DATABASE_URL must be a postgresql:// URI including your database password");
        allValid = false;
      } else {
        console.log(
          `[OK] DATABASE_URL format valid (host: ${parsedDb.hostname}, port: ${parsedDb.port || "5432"}, db: ${parsedDb.pathname.replace("/", "") || "postgres"})`
        );
      }
    } catch {
      console.log(
        "[FAIL] DATABASE_URL could not be parsed as a URI (if your password contains special characters like @, #, /, ?, or %, URL-encode them or wrap password safely)"
      );
      allValid = false;
    }
  }

  if (!allValid) {
    return false;
  }

  let dbOk = false;
  let restOk = false;

  // 7. Non-destructive connectivity check (read-only SELECT 1 + Supabase REST health check)
  try {
    const pool = createPgPool(dbUrl);
    try {
      await pool.query("SELECT 1 AS ok");
      console.log("[OK] PostgreSQL connection succeeded (SELECT 1)");
      dbOk = true;
    } finally {
      await pool.end();
    }
  } catch (err) {
    const msg = err instanceof Error ? scrubCredentials(err.message) : "Unknown connection error";
    console.log(`[FAIL] PostgreSQL connection failed: ${msg}`);
  }

  try {
    const baseUrl = url!.replace(/\/$/, "");
    const buildHeaders = (key: string): Record<string, string> =>
      key.startsWith("sb_publishable_") || key.startsWith("sb_secret_")
        ? { apikey: key }
        : { apikey: key, Authorization: `Bearer ${key}` };

    // Note: /rest/v1/ OpenAPI schema root intentionally denies sb_publishable_* keys (401);
    // /auth/v1/health validates publishable keys cleanly without requiring tables to exist yet.
    const anonRes = await fetch(`${baseUrl}/auth/v1/health`, {
      headers: buildHeaders(anonKey!),
    });
    const adminRes = await fetch(`${baseUrl}/rest/v1/`, {
      headers: buildHeaders(secretKey!),
    });

    if (!anonRes.ok) {
      console.log(`[FAIL] Supabase Auth health check with Publishable key returned HTTP ${anonRes.status}`);
    } else {
      console.log(`[OK] Supabase reachable with Publishable key (HTTP ${anonRes.status})`);
    }

    if (!adminRes.ok) {
      console.log(`[FAIL] Supabase REST check with Secret key returned HTTP ${adminRes.status}`);
    } else {
      console.log(`[OK] Supabase REST reachable with Secret key (HTTP ${adminRes.status})`);
    }

    restOk = anonRes.ok && adminRes.ok;
  } catch (err) {
    const msg = err instanceof Error ? scrubCredentials(err.message) : "Unknown network error";
    console.log(`[FAIL] Supabase REST check failed: ${msg}`);
  }

  // 8. Report Milestone 4 server-only AI runtime configuration (names only, non-fatal standby)
  const missingAiKeys = getMissingAiServerEnvKeys();
  const modelStatus = resolveConfiguredGeminiModels();
  if (missingAiKeys.length === 0) {
    console.log(
      `[OK] Milestone 4 AI configuration present (model: ${modelStatus.primaryModel}, fallback: ${modelStatus.fallbackModel ?? "none"})`
    );
  } else {
    console.log(
      `[INFO] Milestone 4 AI secrets/models unset (Guided Brief standby): missing ${missingAiKeys.join(", ")}`
    );
  }

  return dbOk && restOk;
}

if (require.main === module) {
  checkEnvConfiguration()
    .then((ok) => {
      if (!ok) process.exit(1);
      console.log("All environment variables verified cleanly.");
    })
    .catch((err) => {
      console.error(err instanceof Error ? scrubCredentials(err.message) : err);
      process.exit(1);
    });
}
