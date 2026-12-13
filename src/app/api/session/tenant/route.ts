import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, jsonError, prisma } from "@/lib/api";
import { switchTenant } from "@/lib/session";
import { createTenantStore } from "@/lib/tenant-store";

const bodySchema = z.object({ tenantId: z.string().min(1) });

export async function POST(request: Request) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Choose a tenant.", 400);
  const allowed = auth.session.memberships.some((membership) => membership.id === parsed.data.tenantId);
  if (!allowed) return jsonError("That tenant is outside this sign-in.", 403);
  const switched = await switchTenant(auth.session.token, parsed.data.tenantId);
  if (!switched) return jsonError("Could not switch tenant.", 403);
  const store = createTenantStore(prisma, parsed.data.tenantId);
  const tenant = auth.session.memberships.find((membership) => membership.id === parsed.data.tenantId);
  await store.writeAudit({
    actor: auth.session.user.email,
    eventType: "tenant_switched",
    entityType: "tenant",
    entityId: parsed.data.tenantId,
    payload: { summary: `Switched into ${tenant?.name ?? "tenant"}.` },
  });
  return NextResponse.json({ ok: true });
}
