import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { secureCookie } from "@/lib/secure-cookie";

const COOKIE = "sieora_session";

export type AppSession = {
  token: string;
  user: { id: string; email: string; name: string };
  tenant: {
    id: string;
    name: string;
    slug: string;
    killSwitchEnabled: boolean;
    autonomyEnabled: boolean;
    autonomyThresholdPct: number;
  };
  memberships: { id: string; name: string; slug: string }[];
};

export async function getSession(): Promise<AppSession | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { token },
    include: { user: { include: { memberships: { include: { tenant: true } } } } },
  });
  if (!session) return null;
  const memberships = session.user.memberships.map((membership) => ({
    id: membership.tenant.id,
    name: membership.tenant.name,
    slug: membership.tenant.slug,
  }));
  const active = session.user.memberships.find((membership) => membership.tenantId === session.activeTenantId);
  const tenant = active?.tenant ?? session.user.memberships[0]?.tenant;
  if (!tenant) return null;
  return {
    token,
    user: { id: session.user.id, email: session.user.email, name: session.user.name },
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      killSwitchEnabled: tenant.killSwitchEnabled,
      autonomyEnabled: tenant.autonomyEnabled,
      autonomyThresholdPct: tenant.autonomyThresholdPct,
    },
    memberships,
  };
}

export async function requirePageSession(): Promise<AppSession> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function createSession(email: string): Promise<{ token: string } | null> {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    include: { memberships: true },
  });
  if (!user || user.memberships.length === 0) return null;
  const token = crypto.randomUUID() + crypto.randomUUID();
  await prisma.session.create({
    data: {
      token,
      userId: user.id,
      activeTenantId: user.memberships[0].tenantId,
    },
  });
  return { token };
}

export async function setSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(),
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { token } });
  jar.delete(COOKIE);
}

export async function switchTenant(token: string, tenantId: string): Promise<boolean> {
  const session = await prisma.session.findUnique({
    where: { token },
    include: { user: { include: { memberships: true } } },
  });
  if (!session) return false;
  const allowed = session.user.memberships.some((membership) => membership.tenantId === tenantId);
  if (!allowed) return false;
  await prisma.session.update({ where: { id: session.id }, data: { activeTenantId: tenantId } });
  return true;
}

export { COOKIE as SESSION_COOKIE };
