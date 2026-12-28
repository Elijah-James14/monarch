import { createPgPool } from "../../src/lib/db/client";
import { seedDatabase, truncateBusinessTables } from "./run-seed";
import { verifyDatabase } from "./verify-db";

export async function resetDatabase(includeAiTables = false): Promise<void> {
  const pool = createPgPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await truncateBusinessTables(client, includeAiTables);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }

  await seedDatabase({ force: true });
  await verifyDatabase();
}

if (require.main === module) {
  const includeAi = process.argv.includes("--include-ai");
  resetDatabase(includeAi)
    .then(() => {
      console.log("Database reset, re-seeded, and verified successfully.");
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
