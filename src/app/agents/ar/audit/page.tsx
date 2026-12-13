import { Card, PageHeader, Pill } from "@/components/ui";
import { prisma } from "@/lib/db";
import { loadAudit } from "@/lib/services/queries";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Audit log" };

const filters = [
  { id: "all", label: "All" },
  { id: "sync_completed", label: "Sync" },
  { id: "guardrail_decision", label: "Guardrails" },
  { id: "draft_queued", label: "Queued" },
  { id: "draft_approved", label: "Approvals" },
  { id: "draft_edited", label: "Edits" },
  { id: "draft_sent", label: "Sends" },
  { id: "draft_skipped", label: "Skips" },
  { id: "reply_triaged", label: "Replies" },
  { id: "kill_switch_toggled", label: "Kill switch" },
];

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const session = await requirePageSession();
  const params = await searchParams;
  const event = params.event ?? "all";
  const data = await loadAudit(prisma, session.tenant.id);
  const entries = event === "all" ? data.entries : data.entries.filter((entry) => entry.eventType === event);

  return (
    <div>
      <PageHeader
        eyebrow="Billing & Collections"
        title="Audit log"
        lede={`Every sync, guardrail decision, approval, edit, reply, and kill-switch change for ${session.tenant.name}.`}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {filters.map((filter) => (
          <a
            key={filter.id}
            href={filter.id === "all" ? "/agents/ar/audit" : `/agents/ar/audit?event=${filter.id}`}
            className={`rounded-full px-3 py-1 text-sm ${event === filter.id ? "bg-ink text-white" : "border border-line bg-card"}`}
          >
            {filter.label}
          </a>
        ))}
      </div>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                {["When", "Actor", "Event", "Detail"].map((heading) => (
                  <th key={heading} className="px-4 py-3 font-medium">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-muted">No events for this filter.</td>
                </tr>
              )}
              {entries.map((entry) => (
                <tr key={entry.id} className="border-t border-line align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-muted">{entry.createdAt}</td>
                  <td className="px-4 py-3">{entry.actor}</td>
                  <td className="px-4 py-3"><Pill tone="neutral">{entry.eventType.replaceAll("_", " ")}</Pill></td>
                  <td className="px-4 py-3">{entry.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
