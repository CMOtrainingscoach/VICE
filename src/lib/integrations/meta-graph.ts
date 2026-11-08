import { graphVersion } from "@/lib/integrations/meta-config";
import type { MetaFacebookPage } from "@/lib/integrations/meta";

async function graphGet<T>(path: string, accessToken: string): Promise<T> {
  const url = path.startsWith("http")
    ? path
    : `https://graph.facebook.com/${graphVersion()}${path.startsWith("/") ? path : `/${path}`}`;
  const sep = url.includes("?") ? "&" : "?";
  const res = await fetch(`${url}${sep}access_token=${encodeURIComponent(accessToken)}`, {
    cache: "no-store",
  });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(json.error?.message || "Meta Graph API-verzoek mislukt");
  }
  return json;
}

export async function fetchMetaProfile(accessToken: string): Promise<{ id: string; name: string; email?: string }> {
  const json = await graphGet<{ id?: string; name?: string; email?: string }>(
    "/me?fields=id,name,email",
    accessToken,
  );
  return {
    id: String(json.id ?? ""),
    name: String(json.name ?? ""),
    email: json.email ? String(json.email) : undefined,
  };
}

export async function listMetaFacebookPages(userAccessToken: string): Promise<MetaFacebookPage[]> {
  const json = await graphGet<{
    data?: {
      id?: string;
      name?: string;
      link?: string;
      access_token?: string;
      instagram_business_account?: { id?: string; username?: string };
    }[];
  }>(
    "/me/accounts?fields=id,name,link,access_token,instagram_business_account{id,username}&limit=100",
    userAccessToken,
  );
  const rows = json.data ?? [];
  return rows
    .filter((r) => r.id && r.name && r.access_token)
    .map((r) => ({
      id: String(r.id),
      name: String(r.name),
      link: r.link ? String(r.link) : null,
      accessToken: String(r.access_token),
      instagramAccountId: r.instagram_business_account?.id ? String(r.instagram_business_account.id) : null,
      instagramUsername: r.instagram_business_account?.username
        ? String(r.instagram_business_account.username)
        : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "nl"));
}
