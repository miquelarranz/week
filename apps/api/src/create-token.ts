import { createDb } from "./db/client";
import { loadOwnerId, resolveOwnerEmail } from "./owner";
import { createAuthService } from "./services/auth";
import { PgTokenStore } from "./store/token-store.pg";
import { PgUserStore } from "./store/user-store.pg";

/** Creates a personal access token for the owner straight in the database and returns the secret. */
export async function createTokenCli(
  databaseUrl: string,
  name: string,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const ownerEmail = resolveOwnerEmail(env);
  const { db, close } = createDb(databaseUrl);
  try {
    const userId = await loadOwnerId(new PgUserStore(db), ownerEmail);
    // Only token creation is used, so the session settings are placeholders.
    const auth = createAuthService(new PgTokenStore(db), {
      allowedEmail: ownerEmail,
      sessionSecret: "unused",
      sessionTtlSeconds: 1,
      userId,
    });
    return (await auth.createToken(name)).token;
  } finally {
    await close();
  }
}

if (process.argv[1]?.endsWith("create-token.ts")) {
  const name = process.argv.slice(2).join(" ").trim();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  if (!name) throw new Error("usage: pnpm --filter @week/api token:create <name>");
  console.log(await createTokenCli(url, name));
}
