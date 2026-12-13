import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, jsonError, prisma } from "@/lib/api";
import { decideDraft } from "@/lib/services/actions";

const bodySchema = z.object({
  decision: z.enum(["approve", "edit", "skip"]),
  body: z.string().max(8000).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const { id } = await context.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Draft decision is invalid.", 400);
  const result = await decideDraft({
    db: prisma,
    tenantId: auth.session.tenant.id,
    tenantSlug: auth.session.tenant.slug,
    actor: auth.session.user.email,
    draftId: id,
    decision: parsed.data.decision,
    body: parsed.data.body,
  });
  return NextResponse.json(result.ok ? { message: result.message, sent: result.sent } : { error: result.message }, { status: result.ok ? 200 : result.status });
}
