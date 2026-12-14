import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, jsonError, prisma } from "@/lib/api";
import { updateProfileSettings } from "@/lib/services/actions";

const bodySchema = z.object({
  isVip: z.boolean().optional(),
  overrideTriggerRule: z.enum(["use_due_date", "allow_pre_due"]).nullable().optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const { id } = await context.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Profile update is invalid.", 400);
  const result = await updateProfileSettings({
    db: prisma,
    tenantId: auth.session.tenant.id,
    actor: auth.session.user.email,
    profileId: id,
    ...parsed.data,
  });
  return NextResponse.json(result.ok ? { message: result.message } : { error: result.message }, { status: result.ok ? 200 : result.status });
}
