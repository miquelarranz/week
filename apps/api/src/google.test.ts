import { describe, expect, it } from "vitest";
import { createGoogleOAuth } from "./google";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(responses: Response[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = responses.shift();
    if (!next) throw new Error("unexpected request");
    return next;
  }) as typeof fetch;
  const google = createGoogleOAuth({
    clientId: "cid",
    clientSecret: "csecret",
    redirectUri: "http://localhost:3000/auth/callback",
    fetch: fakeFetch,
  });
  return { google, calls };
}

describe("createGoogleOAuth", () => {
  it("builds the authorization url with state and redirect uri", () => {
    const url = new URL(setup([]).google.authorizationUrl("st"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "cid",
      redirect_uri: "http://localhost:3000/auth/callback",
      response_type: "code",
      state: "st",
    });
  });

  it("exchanges the code and reads the profile", async () => {
    const { google, calls } = setup([
      json({ access_token: "at" }),
      json({ email: "me@example.com", email_verified: true }),
    ]);
    expect(await google.exchangeCode("the-code")).toEqual({
      email: "me@example.com",
      emailVerified: true,
    });
    expect(String(calls[0]?.init?.body)).toContain("code=the-code");
    expect(String(calls[0]?.init?.body)).toContain("client_secret=csecret");
    expect(calls[1]?.init?.headers).toEqual({ authorization: "Bearer at" });
  });

  it("treats a missing email_verified as unverified", async () => {
    const { google } = setup([json({ access_token: "at" }), json({ email: "a@b.c" })]);
    expect((await google.exchangeCode("c")).emailVerified).toBe(false);
  });

  it("throws when Google refuses the code or the profile call", async () => {
    await expect(setup([json({}, 400)]).google.exchangeCode("c")).rejects.toThrow("token exchange");
    await expect(
      setup([json({ access_token: "at" }), json({}, 401)]).google.exchangeCode("c"),
    ).rejects.toThrow("userinfo");
    await expect(setup([json({ nope: 1 })]).google.exchangeCode("c")).rejects.toThrow();
  });
});
