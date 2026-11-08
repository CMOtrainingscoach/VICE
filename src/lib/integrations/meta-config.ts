export function metaAppId() {
  const raw = process.env.META_APP_ID?.trim() ?? "";
  return raw.replace(/^["']|["']$/g, "");
}

export function metaAppSecret() {
  const raw = process.env.META_APP_SECRET?.trim() ?? "";
  return raw.replace(/^["']|["']$/g, "");
}

export function metaAppIdLooksValid() {
  const id = metaAppId();
  return /^\d{8,25}$/.test(id);
}

export function metaOAuthConfigured() {
  return metaAppIdLooksValid() && metaAppSecret().length >= 16;
}

export function graphVersion() {
  const raw = (process.env.META_GRAPH_VERSION?.trim() || "v22.0").replace(/^["']|["']$/g, "");
  return raw.startsWith("v") ? raw : `v${raw}`;
}
