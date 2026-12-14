import { ConnectScreen } from "@/components/connect/ConnectScreen";
import { prisma } from "@/lib/db";
import { loadConnect } from "@/lib/services/queries";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect & sync" };

export default async function ConnectPage() {
  const session = await requirePageSession();
  const data = await loadConnect(prisma, session.tenant.id);
  return <ConnectScreen connections={data.connections} />;
}
