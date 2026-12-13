import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { exchangeAuthorizationCode, oauthConfig } from "@/lib/connectors/oauth";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";
import { createTenantStore } from "@/lib/tenant-store";
import { PROVIDERS, type AccessScope, type Provider } from "@/lib/types";

export async function GET(request: Request, context: { params: Promise<{ provider: string }> }) {
  const session = await getSession();
  const { provider } = await context.params;
  const url = new URL(request.url);
  const back = new URL("/agents/ar/connect", request.url);
  if (!session || !isProvider(provider)) {
    back.searchParams.set("error", "oauth_session");
    return NextResponse.redirect(back);
  }
  const jar = await cookies();
  const raw = jar.get("sieora_oauth")?.value;
  jar.delete("sieora_oauth");
  const pending = raw ? safeJson(raw) : null;
  if (!pending || pending.state !== url.searchParams.get("state") || pending.provider !== provider || pending.tenantId !== session.tenant.id) {
    back.searchParams.set("error", "oauth_state");
    return NextResponse.redirect(back);
  }
  const code = url.searchParams.get("code");
  if (!code) {
    back.searchParams.set("error", url.searchParams.get("error") ?? "oauth_denied");
    return NextResponse.redirect(back);
  }
  const scope = pending.scope === "draft_and_send" ? "draft_and_send" : "read_only";
  const config = oauthConfig(provider, process.env, scope);
  try {
    const token = await exchangeAuthorizationCode(config, code);
    const store = createTenantStore(prisma, session.tenant.id);
    await store.upsertConnection(
      provider,
      {
        status: "connected",
        accessScope: scope,
        externalAccountName: url.searchParams.get("realmId"),
        oauthMeta: JSON.stringify({
          adapter: "oauth",
          accessToken: token.accessToken,
          refreshToken: token.refreshToken,
          realmId: url.searchParams.get("realmId"),
          environment: config.extra?.environment,
        }),
      },
      {
        status: "connected",
        accessScope: scope,
        externalAccountName: url.searchParams.get("realmId"),
        oauthMeta: JSON.stringify({
          adapter: "oauth",
          accessToken: token.accessToken,
          refreshToken: token.refreshToken,
          realmId: url.searchParams.get("realmId"),
          environment: config.extra?.environment,
        }),
      },
    );
    await store.writeAudit({
      actor: session.user.email,
      eventType: "connection_updated",
      entityType: "connection",
      entityId: provider,
      payload: { summary: `Connected live ${provider}. Tokens stay on the tenant connection.` },
    });
    back.searchParams.set("connected", provider);
  } catch {
    back.searchParams.set("error", "oauth_exchange");
  }
  return NextResponse.redirect(back);
}

function isProvider(value: string): value is Provider {
  return (PROVIDERS as readonly string[]).includes(value);
}

function safeJson(value: string): { state?: string; provider?: string; tenantId?: string; scope?: AccessScope } | null {
  try {
    return JSON.parse(value) as { state?: string; provider?: string; tenantId?: string; scope?: AccessScope };
  } catch {
    return null;
  }
}
