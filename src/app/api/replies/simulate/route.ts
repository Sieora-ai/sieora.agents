import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, jsonError, prisma } from "@/lib/api";
import { simulateReply } from "@/lib/services/actions";

const bodySchema = z.object({
  invoiceId: z.string().min(1),
  text: z.string().min(1).max(2000),
});

export async function POST(request: Request) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Reply text is required.", 400);
  const result = await simulateReply({
    db: prisma,
    tenantId: auth.session.tenant.id,
    actor: auth.session.user.email,
    invoiceId: parsed.data.invoiceId,
    text: parsed.data.text,
  });
  return NextResponse.json(
    result.ok
      ? { message: result.message, classification: result.classification, actionTaken: result.actionTaken }
      : { error: result.message },
    { status: result.ok ? 200 : result.status },
  );
}
