import { AppShell } from "@/components/shell/AppShell";
import { prisma } from "@/lib/db";
import { loadShell } from "@/lib/services/queries";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AgentsLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageSession();
  const shell = await loadShell(prisma, session);
  return <AppShell shell={shell}>{children}</AppShell>;
}
