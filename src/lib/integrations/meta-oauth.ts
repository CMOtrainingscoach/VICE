import { createHash, randomBytes } from "node:crypto";
import { integrationRedirectUri, resolveAppBaseUrl } from "@/lib/integrations/google-oauth";
import { graphVersion, metaAppId, metaAppSecret } from "@/lib/integrations/meta-config";

export const META_OAUTH_COOKIE = "vice_meta_oauth";
export const META_REDIRECT_COOKIE = "vice_meta_redirect";
export const META_CONNECT_PATH = "/api/integrations/meta/connect";
export const META_CALLBACK_PATH = "/api/integrations/meta/callback";

export function metaOAuthConfigured() {
  return Boolean(metaAppId() && metaAppSecret());
}

export function metaRedirectUri(baseUrl?: string) {
  return integrationRedirectUri(META_CALLBACK_PATH, baseUrl ?? resolveAppBaseUrl());
}

export function createMetaOAuthState(tenantId: string) {
  const nonce = randomBytes(16).toString("hex");
  const payload = `${tenantId}.${nonce}.${Date.now()}`;
  const sig = createHash("sha256")
    .update(`${payload}.${metaAppSecret() || "vice"}`)
    .digest("hex")
    .slice(0, 24);
  return `${payload}.${sig}`;
}

export function parseMetaOAuthState(state: string): { tenantId: string } | null {
  const parts = state.split(".");
  if (parts.length !== 4) return null;
  const [tenantId, nonce, ts, sig] = parts;
  if (!tenantId || !nonce || !ts || !sig) return null;
  const age = Date.now() - Number(ts);
  if (!Number.isFinite(age) || age < 0 || age > 15 * 60 * 1000) return null;
  const payload = `${tenantId}.${nonce}.${ts}`;
  const expected = createHash("sha256")
    .update(`${payload}.${metaAppSecret() || "vice"}`)
    .digest("hex")
    .slice(0, 24);
  if (expected !== sig) return null;
  return { tenantId };
}

export function buildMetaAuthUrl(state: string, redirectUri: string, scopes: string[]) {
  const params = new URLSearchParams({
    client_id: metaAppId(),
    redirect_uri: redirectUri,
    state,
    response_type: "code",
    scope: scopes.join(","),
  });
  return `https://www.facebook.com/${graphVersion()}/dialog/oauth?${params.toString()}`;
}

export async function exchangeMetaCode(code: string, redirectUri: string) {
  const params = new URLSearchParams({
    client_id: metaAppId(),
    client_secret: metaAppSecret(),
    redirect_uri: redirectUri,
    code,
  });
  const shortUrl = `https://graph.facebook.com/${graphVersion()}/oauth/access_token?${params.toString()}`;
  const shortRes = await fetch(shortUrl, { cache: "no-store" });
  const shortJson = (await shortRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!shortRes.ok || !shortJson.access_token) {
    throw new Error(shortJson.error?.message || "Meta tokenuitwisseling mislukt");
  }

  const longParams = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: metaAppId(),
    client_secret: metaAppSecret(),
    fb_exchange_token: shortJson.access_token,
  });
  const longUrl = `https://graph.facebook.com/${graphVersion()}/oauth/access_token?${longParams.toString()}`;
  const longRes = await fetch(longUrl, { cache: "no-store" });
  const longJson = (await longRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!longRes.ok || !longJson.access_token) {
    throw new Error(longJson.error?.message || "Meta long-lived token mislukt");
  }

  return {
    accessToken: longJson.access_token,
    expiresIn: longJson.expires_in ?? 60 * 24 * 60 * 60,
  };
}
