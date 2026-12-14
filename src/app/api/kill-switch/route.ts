import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, jsonError, prisma } from "@/lib/api";
import { setKillSwitch } from "@/lib/services/actions";

const bodySchema = z.object({ enabled: z.boolean() });

export async function POST(request: Request) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Kill switch needs an on or off value.", 400);
  const result = await setKillSwitch({
    db: prisma,
    tenantId: auth.session.tenant.id,
    actor: auth.session.user.email,
    enabled: parsed.data.enabled,
  });
  return NextResponse.json(result.ok ? { message: result.message } : { error: result.message }, { status: result.ok ? 200 : result.status });
}
