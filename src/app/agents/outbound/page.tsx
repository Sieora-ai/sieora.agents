import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Outbound agents" };

export default function OutboundPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Agents"
        title="Outbound agents"
        lede="This slot is reserved for Sieora's outbound agents. They will use the same sign-in, tenant switcher, and tenant id boundary as Billing & Collections."
      />
      <Card className="max-w-2xl p-6">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-muted">Coming soon</p>
        <p className="mt-3 text-sm leading-6 text-muted">
          Billing & Collections is the active agent in this release. Outbound work can be added as another module under the agent list without changing how tenants, connections, or audit logs are isolated.
        </p>
        <Link href="/agents/ar/connect" className="mt-5 inline-flex rounded-full bg-ink px-4 py-2 text-sm text-white">
          Back to Billing & Collections
        </Link>
      </Card>
    </div>
  );
}
