import { type TokenScope, tokenScopeSchema } from "@week/shared";
import { createDb } from "./db/client";
import { loadOwnerId, resolveAllowedEmails } from "./owner";
import { createAuthService } from "./services/auth";
import { PgTokenStore } from "./store/token-store.pg";
import { PgUserStore } from "./store/user-store.pg";

/**
 * Creates a personal access token straight in the database and returns the secret. The owner is the
 * user with `email` (who must have signed in before), or the owner user when no email is given.
 */
export async function createTokenCli(
  databaseUrl: string,
  name: string,
  env: Record<string, string | undefined> = process.env,
  email?: string,
  scope: TokenScope = "full",
): Promise<string> {
  const allowedEmails = resolveAllowedEmails(env);
  const { db, close } = createDb(databaseUrl);
  try {
    const users = new PgUserStore(db);
    let userId: string;
    if (email) {
      const user = await users.findByEmail(email);
      if (!user) throw new Error(`No user with email ${email}: they must sign in once first`);
      userId = user.id;
    } else {
      userId = await loadOwnerId(users, allowedEmails[0] as string);
    }
    // Only token creation is used, so the session settings are placeholders.
    const auth = createAuthService(new PgTokenStore(db), users, {
      allowedEmails,
      sessionSecret: "unused",
      sessionTtlSeconds: 1,
    });
    return (await auth.createToken(userId, name, scope)).token;
  } finally {
    await close();
  }
}

/** `<name...> [--email <address>] [--scope full|capture]`, the flags may come anywhere. */
export function parseTokenArgs(args: string[]): {
  name: string;
  email?: string;
  scope: TokenScope;
} {
  const words: string[] = [];
  let email: string | undefined;
  let scope = "full";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--email") {
      email = args[++i];
      if (!email) throw new Error("--email needs an address");
    } else if (arg.startsWith("--email=")) {
      email = arg.slice("--email=".length);
    } else if (arg === "--scope") {
      scope = args[++i] ?? "";
    } else if (arg.startsWith("--scope=")) {
      scope = arg.slice("--scope=".length);
    } else {
      words.push(arg);
    }
  }
  const parsed = tokenScopeSchema.safeParse(scope);
  if (!parsed.success) throw new Error("--scope must be full or capture");
  return { name: words.join(" ").trim(), email, scope: parsed.data };
}

if (process.argv[1]?.endsWith("create-token.ts")) {
  const { name, email, scope } = parseTokenArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  if (!name) {
    throw new Error(
      "usage: pnpm --filter @week/api token:create <name> [--email <address>] [--scope full|capture]",
    );
  }
  console.log(await createTokenCli(url, name, process.env, email, scope));
}
