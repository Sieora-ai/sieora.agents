import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, jsonError, prisma } from "@/lib/api";
import { savePolicy } from "@/lib/services/actions";

const bodySchema = z
  .object({
    graceBufferBusinessDays: z.number().int().min(0).max(30),
    minDaysBetweenInvoiceEmails: z.number().int().min(1).max(90),
    maxEmailsPerCustomerPerDay: z.number().int().min(1).max(5),
    stages: z
      .array(
        z.object({
          stage: z.number().int().min(1).max(8),
          daysAfterTrigger: z.number().int().min(0).max(180),
          label: z.string().min(1).max(40),
        }),
      )
      .min(1)
      .max(6),
  })
  .refine((value) => value.stages.every((stage, index) => index === 0 || stage.daysAfterTrigger > value.stages[index - 1].daysAfterTrigger), {
    message: "Cadence days must increase from one stage to the next.",
  });

export async function PUT(request: Request) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Policy is invalid.", 400);
  const result = await savePolicy({
    db: prisma,
    tenantId: auth.session.tenant.id,
    actor: auth.session.user.email,
    ...parsed.data,
  });
  return NextResponse.json(result.ok ? { message: result.message } : { error: result.message }, { status: result.ok ? 200 : result.status });
}
