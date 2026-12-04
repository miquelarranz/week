import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { backfillOwner } from "./backfill";
import { createDb } from "./db/client";
import { resolveOwnerEmail } from "./owner";

export const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

export async function runMigrations(databaseUrl: string): Promise<void> {
  const { db, close } = createDb(databaseUrl);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await close();
  }
}

/**
 * The release command: migrations, then the ownership backfill. The owner email is resolved first,
 * so a missing one fails before anything is changed. Both steps are safe to re-run.
 */
export async function runRelease(
  databaseUrl: string,
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  const ownerEmail = resolveOwnerEmail(env);
  await runMigrations(databaseUrl);
  const { db, close } = createDb(databaseUrl);
  try {
    const result = await backfillOwner(db, ownerEmail);
    console.log(
      `backfill: ${result.tasks} tasks and ${result.tokens} tokens assigned to the owner`,
    );
  } finally {
    await close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  await runRelease(url);
  console.log("release complete");
}
