import { NextResponse, type NextRequest } from "next/server";
import { resolveAppBaseUrl } from "@/lib/integrations/google-oauth";
import { fetchMetaProfile } from "@/lib/integrations/meta-graph";
import {
  META_OAUTH_COOKIE,
  META_REDIRECT_COOKIE,
  exchangeMetaCode,
  metaRedirectUri,
  parseMetaOAuthState,
} from "@/lib/integrations/meta-oauth";
import { getSession, isPlatformAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") ?? "";
  const oauthError = url.searchParams.get("error");
  const errorDesc = url.searchParams.get("error_description");
  const cookieState = request.cookies.get(META_OAUTH_COOKIE)?.value ?? "";
  const cookieRedirect = request.cookies.get(META_REDIRECT_COOKIE)?.value ?? "";

  const parsed = parseMetaOAuthState(state);
  const tenantId = parsed?.tenantId;
  const clearCookies = (response: NextResponse) => {
    response.cookies.set(META_OAUTH_COOKIE, "", { path: "/", maxAge: 0 });
    response.cookies.set(META_REDIRECT_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  };
  const fail = (codeName: string) => {
    const target = tenantId
      ? `/klanten/${tenantId}?tab=instellingen&meta=${codeName}`
      : `/klanten?meta=${codeName}`;
    return clearCookies(NextResponse.redirect(new URL(target, request.url)));
  };

  if (oauthError) {
    console.error("meta oauth", oauthError, errorDesc);
    return fail("denied");
  }
  if (!code || !tenantId) return fail("invalid");
  if (!cookieState || cookieState !== state) return fail("state");

  const session = await getSession();
  if (!session) return clearCookies(NextResponse.redirect(new URL("/login", request.url)));
  if (!(await isPlatformAdmin(session.userId))) return fail("forbidden");

  const redirectUri =
    cookieRedirect || metaRedirectUri(resolveAppBaseUrl(request.nextUrl.origin));

  try {
    const tokens = await exchangeMetaCode(code, redirectUri);
    const profile = await fetchMetaProfile(tokens.accessToken);
    const email = profile.email || profile.name || profile.id;
    const expires = new Date(Date.now() + tokens.expiresIn * 1000).toISOString();
    const supabase = await createClient();
    const upsert = await supabase.schema("app").rpc("upsert_tenant_integration_tokens", {
      p_tenant_id: tenantId,
      p_provider: "meta",
      p_account_email: email,
      p_access_token: tokens.accessToken,
      p_refresh_token: tokens.accessToken,
      p_token_expires_at: expires,
      p_metadata: {
        facebookPageId: "",
        facebookPageName: "",
        facebookPageUrl: "",
        instagramAccountId: "",
        instagramUsername: "",
        metaUserId: profile.id,
        metaUserName: profile.name,
      },
    });
    if (upsert.error) {
      console.error("meta upsert", upsert.error.message);
      return fail("save");
    }

    return clearCookies(
      NextResponse.redirect(
        new URL(`/klanten/${tenantId}?tab=instellingen&meta=connected`, request.url),
      ),
    );
  } catch (error) {
    console.error("meta callback", error);
    return fail("token");
  }
}
