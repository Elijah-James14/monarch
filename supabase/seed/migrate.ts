import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createPgPool } from "../../src/lib/db/client";

export async function runMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  const pool = createPgPool();
  const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied: string[] = [];
  const skipped: string[] = [];

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const existingRes = await client.query<{ filename: string }>(
      "SELECT filename FROM public.schema_migrations"
    );
    const existing = new Set(existingRes.rows.map((r) => r.filename));

    for (const file of files) {
      if (existing.has(file)) {
        skipped.push(file);
        continue;
      }

      const sql = readFileSync(path.join(migrationsDir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO public.schema_migrations (filename) VALUES ($1)",
          [file]
        );
        await client.query("COMMIT");
        applied.push(file);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(
          `Migration failed on ${file}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return { applied, skipped };
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  runMigrations()
    .then(({ applied, skipped }) => {
      console.log("Migrations applied:", applied);
      console.log("Migrations already present (skipped):", skipped);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
