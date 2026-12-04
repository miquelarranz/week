import { createHash } from "node:crypto";
import type { Hono } from "hono";
import type { AuthService } from "./services/auth";

/** Registers a client, approves it as `email` on the consent page and returns its access token. */
export async function connectClient(
  app: Hono,
  auth: AuthService,
  email: string,
): Promise<{ accessToken: string; refreshToken: string; clientId: string }> {
  const redirect = "https://claude.ai/api/mcp/auth_callback";
  const reg = await app.request("/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ redirect_uris: [redirect] }),
  });
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const verifier = "k".repeat(64);
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  const user = await auth.signIn(email);
  if (!user) throw new Error("email not allowed");
  const cookie = `week_session=${auth.createSession(user)}`;
  const html = await (await app.request(`/authorize?${query}`, { headers: { cookie } })).text();
  const fields = Object.fromEntries(
    [...html.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  );
  const approved = await app.request("/authorize", {
    method: "POST",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...fields, decision: "approve" } as Record<
      string,
      string
    >).toString(),
  });
  const code = new URL(approved.headers.get("location") as string).searchParams.get("code");
  const res = await app.request("/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code: code as string,
      redirect_uri: redirect,
      code_verifier: verifier,
    }).toString(),
  });
  const body = (await res.json()) as { access_token: string; refresh_token: string };
  return { accessToken: body.access_token, refreshToken: body.refresh_token, clientId };
}
