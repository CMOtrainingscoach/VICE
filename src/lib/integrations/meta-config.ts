export function metaAppId() {
  return process.env.META_APP_ID?.trim() ?? "";
}

export function metaAppSecret() {
  return process.env.META_APP_SECRET?.trim() ?? "";
}

export function graphVersion() {
  return (process.env.META_GRAPH_VERSION?.trim() || "v22.0").replace(/^v/, "v");
}
