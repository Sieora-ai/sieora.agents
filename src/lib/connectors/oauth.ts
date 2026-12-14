import type { AccessScope, Provider } from "@/lib/types";

export type OAuthEnv = NodeJS.ProcessEnv;

export type OAuthConfig = {
  provider: Provider;
  configured: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  extra?: Record<string, string>;
};

const GMAIL_SCOPES: Record<AccessScope, string[]> = {
  read_only: ["https://www.googleapis.com/auth/gmail.readonly"],
  draft_and_send: ["https://www.googleapis.com/auth/gmail.send"],
};

const MICROSOFT_SCOPES: Record<AccessScope, string[]> = {
  read_only: ["offline_access", "User.Read", "Mail.Read"],
  draft_and_send: ["offline_access", "User.Read", "Mail.Send"],
};

export function oauthConfig(provider: Provider, env: OAuthEnv = process.env, scope: AccessScope = "read_only"): OAuthConfig {
  switch (provider) {
    case "quickbooks": {
      const clientId = env.QBO_CLIENT_ID ?? "";
      const environment = env.QBO_ENVIRONMENT === "production" ? "production" : "sandbox";
      return {
        provider,
        configured: Boolean(clientId && env.QBO_CLIENT_SECRET && env.QBO_REDIRECT_URI),
        clientId,
        clientSecret: env.QBO_CLIENT_SECRET ?? "",
        redirectUri: env.QBO_REDIRECT_URI ?? "",
        authorizeUrl: "https://appcenter.intuit.com/connect/oauth2",
        tokenUrl: "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
        scopes: ["com.intuit.quickbooks.accounting"],
        extra: { environment },
      };
    }
    case "gmail": {
      const clientId = env.GOOGLE_CLIENT_ID ?? "";
      return {
        provider,
        configured: Boolean(clientId && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI),
        clientId,
        clientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
        redirectUri: env.GOOGLE_REDIRECT_URI ?? "",
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        scopes: GMAIL_SCOPES[scope],
      };
    }
    case "microsoft365": {
      const clientId = env.MS_CLIENT_ID ?? "";
      const tenant = env.MS_TENANT || "common";
      return {
        provider,
        configured: Boolean(clientId && env.MS_CLIENT_SECRET && env.MS_REDIRECT_URI),
        clientId,
        clientSecret: env.MS_CLIENT_SECRET ?? "",
        redirectUri: env.MS_REDIRECT_URI ?? "",
        authorizeUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
        tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
        scopes: MICROSOFT_SCOPES[scope],
      };
    }
    case "xero": {
      const clientId = env.XERO_CLIENT_ID ?? "";
      return {
        provider,
        configured: Boolean(clientId && env.XERO_CLIENT_SECRET && env.XERO_REDIRECT_URI),
        clientId,
        clientSecret: env.XERO_CLIENT_SECRET ?? "",
        redirectUri: env.XERO_REDIRECT_URI ?? "",
        authorizeUrl: "https://login.xero.com/identity/connect/authorize",
        tokenUrl: "https://identity.xero.com/connect/token",
        scopes: ["offline_access", "accounting.transactions.read", "accounting.contacts.read"],
      };
    }
    case "sage": {
      const clientId = env.SAGE_CLIENT_ID ?? "";
      return {
        provider,
        configured: Boolean(clientId && env.SAGE_CLIENT_SECRET && env.SAGE_REDIRECT_URI),
        clientId,
        clientSecret: env.SAGE_CLIENT_SECRET ?? "",
        redirectUri: env.SAGE_REDIRECT_URI ?? "",
        authorizeUrl: "https://www.sageone.com/oauth2/auth/central",
        tokenUrl: "https://oauth.accounting.sage.com/token",
        scopes: ["readonly"],
      };
    }
    default: {
      const never: never = provider;
      throw new Error(`Unknown provider ${String(never)}`);
    }
  }
}

export function buildAuthorizeUrl(config: OAuthConfig, state: string): string {
  const url = new URL(config.authorizeUrl);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", config.scopes.join(" "));
  url.searchParams.set("state", state);
  if (config.provider === "gmail") {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
  }
  return url.toString();
}

export async function exchangeAuthorizationCode(config: OAuthConfig, code: string): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
}> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: config.redirectUri,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (config.provider === "quickbooks") {
    headers.authorization = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;
    headers.accept = "application/json";
  }
  const response = await fetch(config.tokenUrl, { method: "POST", headers, body });
  if (!response.ok) {
    throw new Error(`Token exchange failed (${response.status})`);
  }
  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!payload.access_token) throw new Error("Token response did not include an access token");
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? null,
    expiresIn: payload.expires_in ?? null,
  };
}
