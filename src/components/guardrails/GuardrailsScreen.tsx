"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Card, PageHeader, Pill } from "@/components/ui";

type Stage = { stage: number; daysAfterTrigger: number; label: string };
type Profile = {
  id: string;
  customerName: string;
  contactEmail: string;
  paidInvoiceCount: number;
  medianDaysToPay: number | null;
  slowestDaysToPay: number | null;
  typicalDayOfMonth: number | null;
  confidence: string;
  isVip: boolean;
  overrideTriggerRule: string | null;
};

export function GuardrailsScreen({
  policy,
  autonomy,
  profiles,
}: {
  policy: {
    graceBufferBusinessDays: number;
    minDaysBetweenInvoiceEmails: number;
    maxEmailsPerCustomerPerDay: number;
    stages: Stage[];
  };
  autonomy: {
    pct: number;
    threshold: number;
    sampleSize: number;
    unedited: number;
    edited: number;
    ready: boolean;
    enabled: boolean;
    windowStart: string;
  };
  profiles: Profile[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(policy);
  const [message, setMessage] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState(profiles);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(policy);
  }, [policy]);

  useEffect(() => {
    setRows(profiles);
  }, [profiles]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => `${row.customerName} ${row.contactEmail}`.toLowerCase().includes(needle));
  }, [query, rows]);

  async function savePolicy() {
    setSaving(true);
    const response = await fetch("/api/policy", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(form),
    });
    const payload = await response.json();
    setSaving(false);
    setMessage(payload.message ?? payload.error);
    router.refresh();
  }

  async function patchProfile(id: string, patch: { isVip?: boolean; overrideTriggerRule?: string | null }) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    const response = await fetch(`/api/profiles/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    const payload = await response.json();
    setMessage(payload.message ?? payload.error);
    if (!response.ok) router.refresh();
  }

  return (
    <div>
      <PageHeader
        eyebrow="Billing & Collections"
        title="Guardrails & payment profiles"
        lede="These rules decide whether a reminder can be drafted. A customer is not chased before their usual pay date, VIP accounts stay manual, and autonomy stays off until unedited approvals clear the threshold."
      />
      {message && <p className="mb-6 rounded-xl border border-line bg-white px-4 py-3 text-sm">{message}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
        <Card className="p-5">
          <h2 className="text-lg font-medium">Reminder policy</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="Grace buffer (business days)" value={form.graceBufferBusinessDays} onChange={(value) => setForm({ ...form, graceBufferBusinessDays: value })} />
            <Field label="Min days between emails" value={form.minDaysBetweenInvoiceEmails} onChange={(value) => setForm({ ...form, minDaysBetweenInvoiceEmails: value })} />
            <Field label="Max emails / customer / day" value={form.maxEmailsPerCustomerPerDay} onChange={(value) => setForm({ ...form, maxEmailsPerCustomerPerDay: value })} />
          </div>
          <div className="mt-5">
            <h3 className="text-sm font-medium">Cadence after the effective trigger date</h3>
            <div className="mt-3 space-y-2">
              {form.stages.map((stage, index) => (
                <label key={stage.stage} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-sm">
                  <span>Stage {stage.stage} · {stage.label}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-muted">+</span>
                    <input
                      type="number"
                      min={0}
                      className="w-20 rounded-lg border border-line px-2 py-1"
                      value={stage.daysAfterTrigger}
                      aria-label={`${stage.label} days after trigger`}
                      onChange={(event) => {
                        const stages = form.stages.map((row, rowIndex) => rowIndex === index ? { ...row, daysAfterTrigger: Number(event.target.value) } : row);
                        setForm({ ...form, stages });
                      }}
                    />
                    <span className="text-muted">days</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <button type="button" className="mt-5 rounded-full bg-ink px-4 py-2 text-sm text-white disabled:opacity-60" disabled={saving} onClick={savePolicy}>
            {saving ? "Saving…" : "Save guardrails"}
          </button>
        </Card>

        <Card className="p-5">
          <h2 className="text-lg font-medium">Autonomy readiness</h2>
          <div className="mt-4 flex items-center gap-4">
            <Meter pct={autonomy.pct} />
            <div className="text-sm leading-6">
              <div className="font-medium">{autonomy.ready ? "Threshold met" : "Human approval required"}</div>
              <p className="text-muted">{autonomy.unedited} unedited · {autonomy.edited} edited · {autonomy.sampleSize} decisions since {autonomy.windowStart}.</p>
              <p className="mt-2 text-muted">Target {autonomy.threshold}%. Autonomy is {autonomy.enabled ? "enabled" : "off"} for this tenant.</p>
            </div>
          </div>
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="text-lg font-medium">Customer payment profiles</h2>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search customers"
            aria-label="Search customers"
            className="w-full rounded-full border border-line px-3 py-1.5 text-sm sm:w-64"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                {["Customer", "Paid", "Median", "Slowest", "Typical day", "Confidence", "VIP", "Override"].map((heading) => (
                  <th key={heading} className="px-4 py-3 font-medium">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((profile) => (
                <tr key={profile.id} className="border-t border-line">
                  <td className="px-4 py-3">
                    <div className="font-medium">{profile.customerName}</div>
                    <div className="text-xs text-muted">{profile.contactEmail}</div>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{profile.paidInvoiceCount}</td>
                  <td className="px-4 py-3 tabular-nums">{profile.medianDaysToPay == null ? "—" : `${profile.medianDaysToPay}d`}</td>
                  <td className="px-4 py-3 tabular-nums">{profile.slowestDaysToPay == null ? "—" : `${profile.slowestDaysToPay}d`}</td>
                  <td className="px-4 py-3 tabular-nums">{profile.typicalDayOfMonth == null ? "—" : profile.typicalDayOfMonth}</td>
                  <td className="px-4 py-3"><Pill tone={profile.confidence === "high" ? "good" : "warn"}>{profile.confidence}</Pill></td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={profile.isVip}
                      aria-label={`VIP for ${profile.customerName}`}
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${profile.isVip ? "bg-ink text-white" : "bg-stone-100 text-stone-600"}`}
                      onClick={() => patchProfile(profile.id, { isVip: !profile.isVip })}
                    >
                      {profile.isVip ? "VIP" : "No"}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Override for ${profile.customerName}`}
                      className="rounded-lg border border-line bg-white px-2 py-1"
                      value={profile.overrideTriggerRule ?? ""}
                      onChange={(event) => patchProfile(profile.id, { overrideTriggerRule: event.target.value || null })}
                    >
                      <option value="">Usual pay date</option>
                      <option value="use_due_date">Use due date</option>
                      <option value="allow_pre_due">Allow pre-due</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      <input type="number" className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function Meter({ pct }: { pct: number }) {
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const filled = circumference * (Math.max(0, Math.min(pct, 100)) / 100);
  return (
    <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" role="img" aria-label={`${pct}% unedited approvals`}>
      <circle cx="60" cy="60" r={radius} fill="none" stroke="#e7e0d4" strokeWidth="10" />
      <circle
        cx="60"
        cy="60"
        r={radius}
        fill="none"
        stroke="#1f6f5b"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${filled} ${circumference - filled}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" textAnchor="middle" fontSize="22" fill="#1c1915">{pct}%</text>
      <text x="60" y="76" textAnchor="middle" fontSize="9" fill="#6f675e">unedited</text>
    </svg>
  );
}
