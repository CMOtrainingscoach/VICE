"use server";

import { revalidatePath } from "next/cache";
import { listMetaFacebookPages } from "@/lib/integrations/meta-graph";
import {
  parseMetaPublic,
  type MetaFacebookPage,
  type MetaPublicStatus,
} from "@/lib/integrations/meta";
import { requirePlatformAdminMfa, requireSession } from "@/lib/auth/session";
import { parseGoogleIntegrationSecrets } from "@/lib/integrations/google-oauth";
import { createClient } from "@/lib/supabase/server";
import { integrationMigrationMessage } from "@/modules/integrations/tenant-integration-access";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const MISSING = /get_tenant_integration|upsert_tenant_integration|disconnect_tenant_integration|tenant_integrations_provider|schema cache|does not exist|Could not find the function/i;

function migrationMsg(message: string) {
  return MISSING.test(message) ? "Pas migratie 20260330136425_meta_integration.sql toe in Supabase." : message;
}

async function authed() {
  const session = await requireSession();
  await requirePlatformAdminMfa(session);
  return createClient();
}

async function metaUserAccessToken(supabase: Awaited<ReturnType<typeof authed>>, tenantId: string) {
  const secretsResult = await supabase.schema("app").rpc("get_tenant_integration_secrets", {
    p_tenant_id: tenantId,
    p_provider: "meta",
  });
  if (secretsResult.error) throw new Error(migrationMsg(secretsResult.error.message));
  const secrets = parseGoogleIntegrationSecrets(secretsResult.data);
  const token = secrets?.refreshToken || secrets?.accessToken;
  if (!token) throw new Error("Geen Meta-koppeling gevonden. Koppel opnieuw in Instellingen.");
  return { token, accountEmail: secrets?.accountEmail ?? "" };
}

export async function getMetaStatusAction(tenantId: string): Promise<ActionResult<MetaPublicStatus>> {
  const supabase = await authed();
  const result = await supabase.schema("app").rpc("get_tenant_integration_public", {
    p_tenant_id: tenantId,
    p_provider: "meta",
  });
  if (result.error) return { ok: false, error: migrationMsg(result.error.message) };
  return { ok: true, data: parseMetaPublic(result.data) };
}

export async function listTenantMetaFacebookPagesAction(
  tenantId: string,
): Promise<ActionResult<MetaFacebookPage[]>> {
  try {
    const supabase = await authed();
    const { token } = await metaUserAccessToken(supabase, tenantId);
    const pages = await listMetaFacebookPages(token);
    return { ok: true, data: pages };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Pagina's ophalen mislukt" };
  }
}

export async function selectMetaFacebookPageAction(
  tenantId: string,
  page: MetaFacebookPage,
): Promise<ActionResult<MetaPublicStatus>> {
  try {
    const supabase = await authed();
    const { token, accountEmail } = await metaUserAccessToken(supabase, tenantId);
    const upsert = await supabase.schema("app").rpc("upsert_tenant_integration_tokens", {
      p_tenant_id: tenantId,
      p_provider: "meta",
      p_account_email: accountEmail,
      p_access_token: page.accessToken,
      p_refresh_token: token,
      p_token_expires_at: null,
      p_metadata: {},
    });
    if (upsert.error) return { ok: false, error: migrationMsg(upsert.error.message) };

    const updated = await supabase.schema("app").rpc("update_tenant_integration_metadata", {
      p_tenant_id: tenantId,
      p_provider: "meta",
      p_metadata: {
        facebookPageId: page.id,
        facebookPageName: page.name,
        facebookPageUrl: page.link ?? "",
        instagramAccountId: page.instagramAccountId ?? "",
        instagramUsername: page.instagramUsername ?? "",
      },
    });
    if (updated.error) return { ok: false, error: migrationMsg(updated.error.message) };

    revalidatePath(`/klanten/${tenantId}`);
    return { ok: true, data: parseMetaPublic(updated.data) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Pagina opslaan mislukt" };
  }
}

export async function disconnectMetaAction(tenantId: string): Promise<ActionResult> {
  const supabase = await authed();
  const result = await supabase.schema("app").rpc("disconnect_tenant_integration", {
    p_tenant_id: tenantId,
    p_provider: "meta",
  });
  if (result.error) return { ok: false, error: migrationMsg(result.error.message) };
  revalidatePath(`/klanten/${tenantId}`);
  return { ok: true };
}
