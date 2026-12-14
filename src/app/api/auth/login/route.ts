import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api";
import { createSession, setSessionCookie } from "@/lib/session";

const bodySchema = z.object({ email: z.string().email() });

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Choose a demo sign-in.", 400);
  const session = await createSession(parsed.data.email);
  if (!session) return jsonError("That demo user is not seeded.", 401);
  await setSessionCookie(session.token);
  return NextResponse.json({ ok: true });
}
