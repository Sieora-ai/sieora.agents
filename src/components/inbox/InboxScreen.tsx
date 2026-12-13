"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, PageHeader, Pill } from "@/components/ui";

type Check = { id: string; status: string; detail: string };
type Draft = {
  id: string;
  stage: number;
  toEmail: string;
  subject: string;
  body: string;
  supervisorStatus: string;
  supervisorNotes: string;
  approvalStatus: string;
  checks: Check[];
  invoiceNumber: string;
  amount: string;
  customerName: string;
};
type InvoiceOption = { id: string; invoiceNumber: string; customerName: string; status: string };
type Bucket = { amount: number; count: number; label: string };

const EXAMPLES = [
  "Please find proof of payment attached.",
  "We dispute this invoice. The hours do not match the purchase order.",
  "We will pay on 2026-12-20.",
  "I am out of office until 22 December 2026.",
  "Thanks, looping in a colleague.",
];

export function InboxScreen({
  summary,
  drafts,
  reviewed,
  invoices,
  killSwitchOn,
}: {
  summary: { total: Bucket; pastUsual: Bucket; held: Bucket; vip: Bucket };
  drafts: Draft[];
  reviewed: Draft[];
  invoices: InvoiceOption[];
  killSwitchOn: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState(invoices[0]?.id ?? "");
  const [replyText, setReplyText] = useState(EXAMPLES[0]);

  async function decide(id: string, decision: "approve" | "edit" | "skip", body?: string) {
    setBusy(id + decision);
    const response = await fetch(`/api/drafts/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision, body }),
    });
    const payload = await response.json();
    setBusy(null);
    setMessage(payload.message ?? payload.error);
    if (response.ok) {
      setEditing(null);
      router.refresh();
    }
  }

  async function simulate() {
    setBusy("reply");
    const response = await fetch("/api/replies/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoiceId, text: replyText }),
    });
    const payload = await response.json();
    setBusy(null);
    setMessage(payload.message ?? payload.error);
    if (response.ok) router.refresh();
  }

  return (
    <div>
      <PageHeader
        eyebrow="Billing & Collections"
        title="Approval inbox"
        lede="Every draft below already passed the guardrail engine. Approve it, edit it, or skip it. A sandbox send is recorded in Sieora and is not delivered to the customer."
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total open AR" value={summary.total.label} detail={`${summary.total.count} balances, including paused and disputed`} />
        <Stat label="Past usual pay date" value={summary.pastUsual.label} detail={`${summary.pastUsual.count} open invoices`} />
        <Stat label="Inside pay window" value={summary.held.label} detail={`${summary.held.count} held`} />
        <Stat label="VIP / manual" value={summary.vip.label} detail={`${summary.vip.count} not auto-queued`} />
      </div>

      {message && <p className="mb-6 rounded-xl border border-line bg-white px-4 py-3 text-sm">{message}</p>}

      <div className="space-y-4">
        {drafts.length === 0 && (
          <Card className="p-8 text-sm text-muted">No reminders are waiting. Run a read-only sync after the usual pay date, or clear a pause.</Card>
        )}
        {drafts.map((draft) => (
          <Card key={draft.id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Stage {draft.stage}</p>
                <h2 className="mt-1 text-xl font-medium">{draft.customerName}</h2>
                <p className="text-sm text-muted">{draft.invoiceNumber} · {draft.amount} · {draft.toEmail}</p>
              </div>
              <div className="flex gap-2">
                <Pill tone={draft.supervisorStatus === "passed" ? "good" : "bad"}>{draft.supervisorStatus === "passed" ? "Supervisor passed" : "Supervisor flagged"}</Pill>
                <Pill tone={draft.approvalStatus === "blocked" ? "bad" : "info"}>{draft.approvalStatus}</Pill>
              </div>
            </div>
            <p className="mt-4 text-sm font-medium">{draft.subject}</p>
            {editing === draft.id ? (
              <textarea className="mt-2 min-h-40 w-full rounded-xl border border-line bg-white p-3 text-sm leading-6" value={editBody} onChange={(event) => setEditBody(event.target.value)} aria-label={`Edit reminder for ${draft.invoiceNumber}`} />
            ) : (
              <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-[#f7f4ee] p-4 font-sans text-sm leading-6">{draft.body}</pre>
            )}
            <ul className="mt-4 space-y-1 text-sm">
              {draft.checks.filter((check) => check.status !== "skipped").map((check) => (
                <li key={check.id} className="flex gap-2">
                  <span className={check.status === "passed" ? "text-moss" : "text-copper"}>{check.status === "passed" ? "Pass" : "Stop"}</span>
                  <span className="text-muted">{check.detail}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">{draft.supervisorNotes}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {editing === draft.id ? (
                <>
                  <button type="button" className="rounded-full bg-ink px-3 py-1.5 text-sm text-white disabled:opacity-50" disabled={killSwitchOn || busy !== null} onClick={() => decide(draft.id, "edit", editBody)}>Edit & approve</button>
                  <button type="button" className="rounded-full border border-line px-3 py-1.5 text-sm" onClick={() => setEditing(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <button type="button" className="rounded-full bg-moss px-3 py-1.5 text-sm text-white disabled:opacity-50" disabled={killSwitchOn || draft.supervisorStatus !== "passed" || busy !== null} onClick={() => decide(draft.id, "approve")}>Approve</button>
                  <button type="button" className="rounded-full border border-line px-3 py-1.5 text-sm" disabled={busy !== null} onClick={() => { setEditing(draft.id); setEditBody(draft.body); }}>Edit</button>
                  <button type="button" className="rounded-full border border-line px-3 py-1.5 text-sm" disabled={busy !== null} onClick={() => decide(draft.id, "skip")}>Skip</button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>

      {reviewed.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-medium">Recently reviewed</h2>
          <ul className="space-y-2 text-sm">
            {reviewed.map((draft) => (
              <li key={draft.id} className="flex justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3">
                <span>{draft.customerName} · {draft.invoiceNumber}</span>
                <span className="text-muted">{draft.approvalStatus.replaceAll("_", " ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Card className="mt-8 p-5">
        <h2 className="text-lg font-medium">Simulate a client reply</h2>
        <p className="mt-1 text-sm text-muted">Runs the reply triage state machine on this tenant. Disputes halt reminders. Promises and proof of payment pause the invoice. Nothing is emailed back.</p>
        <div className="mt-4 grid gap-3">
          <label className="text-sm">
            <span className="text-muted">Invoice</span>
            <select className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={invoiceId} onChange={(event) => setInvoiceId(event.target.value)}>
              {invoices.map((invoice) => (
                <option key={invoice.id} value={invoice.id}>{invoice.invoiceNumber} · {invoice.customerName} · {invoice.status}</option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className="rounded-full border border-line px-3 py-1 text-xs" onClick={() => setReplyText(example)}>{example.slice(0, 42)}</button>
            ))}
          </div>
          <textarea className="min-h-24 rounded-xl border border-line p-3 text-sm" value={replyText} onChange={(event) => setReplyText(event.target.value)} aria-label="Simulated client reply" />
          <button type="button" className="w-fit rounded-full bg-ink px-4 py-2 text-sm text-white disabled:opacity-50" disabled={!invoiceId || busy === "reply"} onClick={simulate}>
            {busy === "reply" ? "Running…" : "Run triage"}
          </button>
        </div>
      </Card>
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{label}</p>
      <p className="mt-2 font-display text-3xl tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted">{detail}</p>
    </Card>
  );
}
