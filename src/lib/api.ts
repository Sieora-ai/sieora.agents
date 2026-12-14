import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession, type AppSession } from "@/lib/session";

export async function authed(): Promise<
  { session: AppSession; error: null } | { session: null; error: NextResponse }
> {
  const session = await getSession();
  if (!session) {
    return { session: null, error: NextResponse.json({ error: "Sign in required." }, { status: 401 }) };
  }
  return { session, error: null };
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export { prisma };
