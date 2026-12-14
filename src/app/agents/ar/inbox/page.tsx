import { InboxScreen } from "@/components/inbox/InboxScreen";
import { prisma } from "@/lib/db";
import { loadInbox } from "@/lib/services/queries";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approval inbox" };

export default async function InboxPage() {
  const session = await requirePageSession();
  const data = await loadInbox(prisma, session.tenant.id);
  return (
    <InboxScreen
      summary={data.summary}
      drafts={data.drafts}
      reviewed={data.reviewed}
      invoices={data.invoices}
      killSwitchOn={session.tenant.killSwitchEnabled}
    />
  );
}
