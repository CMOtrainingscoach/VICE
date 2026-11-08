import { type NextRequest } from "next/server";
import { startMetaIntegrationConnect } from "@/lib/integrations/meta-connect-handler";
import {
  META_OAUTH_COOKIE,
  META_REDIRECT_COOKIE,
  buildMetaAuthUrlForTenant,
  metaRedirectUri,
} from "@/lib/integrations/meta";

export async function GET(request: NextRequest) {
  const tenantId = request.nextUrl.searchParams.get("tenantId")?.trim();
  return startMetaIntegrationConnect({
    request,
    tenantId,
    buildAuthUrl: buildMetaAuthUrlForTenant,
    redirectUri: metaRedirectUri,
    oauthCookieName: META_OAUTH_COOKIE,
    redirectCookieName: META_REDIRECT_COOKIE,
    missingTenantRedirect: "/klanten?meta=missing-tenant",
  });
}
