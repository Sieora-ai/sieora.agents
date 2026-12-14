import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { oauthConfig, buildAuthorizeUrl } from "@/lib/connectors/oauth";
import { secureCookie } from "@/lib/secure-cookie";
import { getSession } from "@/lib/session";
import { PROVIDERS, type AccessScope, type Provider } from "@/lib/types";

export async function GET(request: Request, context: { params: Promise<{ provider: string }> }) {
  const session = await getSession();
  const { provider } = await context.params;
  const login = new URL("/login", request.url);
  if (!session) return NextResponse.redirect(login);
  if (!isProvider(provider)) return NextResponse.redirect(new URL("/agents/ar/connect?error=unknown_provider", request.url));
  const scope = new URL(request.url).searchParams.get("scope") === "draft_and_send" ? "draft_and_send" : "read_only";
  const config = oauthConfig(provider, process.env, scope as AccessScope);
  const back = new URL("/agents/ar/connect", request.url);
  if (!config.configured) {
    back.searchParams.set("error", "oauth_not_configured");
    return NextResponse.redirect(back);
  }
  const state = crypto.randomUUID();
  const jar = await cookies();
  jar.set("sieora_oauth", JSON.stringify({ state, provider, tenantId: session.tenant.id, scope }), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(),
    path: "/",
    maxAge: 60 * 10,
  });
  return NextResponse.redirect(buildAuthorizeUrl(config, state));
}

function isProvider(value: string): value is Provider {
  return (PROVIDERS as readonly string[]).includes(value);
}
