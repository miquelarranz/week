import { z } from "zod";

export interface GoogleProfile {
  email: string;
  emailVerified: boolean;
}

/** The Google side of the OAuth authorization-code flow. Replaced by a fake in tests. */
export interface GoogleOAuth {
  authorizationUrl(state: string): string;
  /** Trades the callback code for the signed-in account. Throws when Google refuses it. */
  exchangeCode(code: string): Promise<GoogleProfile>;
}

export interface GoogleOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetch?: typeof fetch;
}

const tokenResponse = z.object({ access_token: z.string() });
const userInfo = z.object({ email: z.string(), email_verified: z.boolean().optional() });

export function createGoogleOAuth(options: GoogleOptions): GoogleOAuth {
  const doFetch = options.fetch ?? fetch;
  return {
    authorizationUrl(state) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({
        client_id: options.clientId,
        redirect_uri: options.redirectUri,
        response_type: "code",
        scope: "openid email",
        state,
        prompt: "select_account",
      }).toString();
      return url.toString();
    },

    async exchangeCode(code) {
      const tokenRes = await doFetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: options.clientId,
          client_secret: options.clientSecret,
          redirect_uri: options.redirectUri,
          grant_type: "authorization_code",
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!tokenRes.ok) throw new Error(`google token exchange failed: ${tokenRes.status}`);
      const { access_token } = tokenResponse.parse(await tokenRes.json());

      const infoRes = await doFetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { authorization: `Bearer ${access_token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!infoRes.ok) throw new Error(`google userinfo failed: ${infoRes.status}`);
      const info = userInfo.parse(await infoRes.json());
      return { email: info.email, emailVerified: info.email_verified === true };
    },
  };
}
