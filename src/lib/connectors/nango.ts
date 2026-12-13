export type NangoEnv = {
  NANGO_SECRET_KEY?: string;
  NANGO_HOST?: string;
  [key: string]: string | undefined;
};

export type NangoConnectionRef = {
  providerConfigKey: string;
  connectionId: string;
};

/** Nango-ready token lookup. Returns null when Nango is not configured. */
export async function fetchNangoAccessToken(env: NangoEnv, ref: NangoConnectionRef): Promise<string | null> {
  if (!env.NANGO_SECRET_KEY) return null;
  const host = (env.NANGO_HOST || "https://api.nango.dev").replace(/\/$/, "");
  const url = new URL(`${host}/connection/${encodeURIComponent(ref.connectionId)}`);
  url.searchParams.set("provider_config_key", ref.providerConfigKey);
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${env.NANGO_SECRET_KEY}` },
  });
  if (!response.ok) throw new Error(`Nango connection lookup failed (${response.status})`);
  const payload = (await response.json()) as { credentials?: { access_token?: string } };
  return payload.credentials?.access_token ?? null;
}
