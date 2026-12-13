import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, jsonError, prisma } from "@/lib/api";
import { bookBySlug } from "@/lib/demo/books";
import { connectProvider, disconnectProvider } from "@/lib/services/actions";
import { PROVIDERS } from "@/lib/types";

const bodySchema = z.object({
  action: z.enum(["connect", "disconnect"]),
  provider: z.enum(PROVIDERS),
  accessScope: z.enum(["read_only", "draft_and_send"]).optional(),
});

export async function POST(request: Request) {
  const auth = await authed();
  if (!auth.session) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Connection request is incomplete.", 400);
  const book = bookBySlug(auth.session.tenant.slug);
  const accountName = book && parsed.data.provider === book.accountingProvider
    ? book.accountingAccountName
    : book && parsed.data.provider === book.emailProvider
      ? book.emailAccountName
      : `${auth.session.tenant.name} sandbox`;
  const result = parsed.data.action === "disconnect"
    ? await disconnectProvider({
        db: prisma,
        tenantId: auth.session.tenant.id,
        actor: auth.session.user.email,
        provider: parsed.data.provider,
      })
    : await connectProvider({
        db: prisma,
        tenantId: auth.session.tenant.id,
        actor: auth.session.user.email,
        provider: parsed.data.provider,
        mode: "sandbox",
        accessScope: parsed.data.provider === "gmail" || parsed.data.provider === "microsoft365"
          ? parsed.data.accessScope ?? "draft_and_send"
          : "read_only",
        externalAccountName: accountName,
      });
  return NextResponse.json(result.ok ? { message: result.message } : { error: result.message }, { status: result.ok ? 200 : result.status });
}
