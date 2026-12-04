import { z } from "zod";

export const TOKEN_NAME_MAX_LENGTH = 100;

/** What a token may do: `full` is everything, `capture` only creates backlog tasks (`POST /tasks`). */
export const tokenScopeSchema = z.enum(["full", "capture"]);
export type TokenScope = z.infer<typeof tokenScopeSchema>;

/** A personal access token as listed. The secret is only ever shown once, on creation. */
export const accessTokenSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  scope: tokenScopeSchema,
  createdAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable(),
});
export type AccessToken = z.infer<typeof accessTokenSchema>;

export const createAccessTokenInputSchema = z.object({
  name: z.string().trim().min(1, "name must not be empty").max(TOKEN_NAME_MAX_LENGTH),
  /** Defaults to `full`. */
  scope: tokenScopeSchema.default("full"),
});
export type CreateAccessTokenInput = z.input<typeof createAccessTokenInputSchema>;

/** The creation response: the token record plus the secret, shown once. */
export const createdAccessTokenSchema = accessTokenSchema.extend({ token: z.string() });
export type CreatedAccessToken = z.infer<typeof createdAccessTokenSchema>;

export const accessTokenListSchema = z.object({ tokens: z.array(accessTokenSchema) });
export type AccessTokenList = z.infer<typeof accessTokenListSchema>;

/** The signed-in user, as returned by `GET /auth/me`. */
export const sessionSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  /** IANA zone the user's today and week are in. */
  timezone: z.string(),
});
export type SessionInfo = z.infer<typeof sessionSchema>;
