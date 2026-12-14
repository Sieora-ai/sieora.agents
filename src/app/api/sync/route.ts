import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, prisma } from "@/lib/api";
import { runSync } from "@/lib/services/actions";

const bodySchema = z.object({ provider: z.string().optional() });

export async function POST(request: Request) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  const result = await runSync({
    db: prisma,
    tenantId: auth.session.tenant.id,
    tenantSlug: auth.session.tenant.slug,
    actor: auth.session.user.email,
    provider: parsed.success ? parsed.data.provider : undefined,
  });
  return NextResponse.json(
    result.ok ? { message: result.message, result: result.result } : { error: result.message },
    { status: result.ok ? 200 : result.status },
  );
}
