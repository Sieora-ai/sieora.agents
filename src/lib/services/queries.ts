import type { PrismaClient } from "@prisma/client";
import { oauthConfig } from "@/lib/connectors/oauth";
import { PROVIDER_INFO } from "@/lib/connectors/providers";
import { autonomyReadiness } from "@/lib/engines/autonomy";
import { summarizeAr } from "@/lib/engines/ar-summary";
import { calendarDate, todayISO } from "@/lib/engines/business-days";
import { readPolicy, type PolicyShape } from "@/lib/services/policy";
import { createTenantStore } from "@/lib/tenant-store";
import { formatMoneyPlain } from "@/lib/money";

export type ShellData = {
  user: { name: string; email: string };
  tenant: {
    id: string;
    name: string;
    slug: string;
    killSwitchEnabled: boolean;
    autonomyEnabled: boolean;
    autonomyThresholdPct: number;
  };
  memberships: { id: string; name: string; slug: string }[];
  pendingDrafts: number;
};

export async function loadShell(
  db: PrismaClient,
  session: {
    user: ShellData["user"];
    tenant: ShellData["tenant"];
    memberships: ShellData["memberships"];
  },
): Promise<ShellData> {
  const store = createTenantStore(db, session.tenant.id);
  const drafts = await store.drafts();
  return {
    user: session.user,
    tenant: session.tenant,
    memberships: session.memberships,
    pendingDrafts: drafts.filter((draft) => draft.approvalStatus === "pending").length,
  };
}

export async function loadConnect(db: PrismaClient, tenantId: string) {
  const store = createTenantStore(db, tenantId);
  const rows = await store.connections();
  const byProvider = new Map(rows.map((row) => [row.provider, row]));
  return {
    connections: PROVIDER_INFO.map((info) => {
      const row = byProvider.get(info.id);
      const config = oauthConfig(info.id, process.env, info.defaultScope);
      return {
        provider: info.id,
        label: info.label,
        kind: info.kind,
        description: info.description,
        status: row?.status ?? "disconnected",
        accessScope: row?.accessScope ?? info.defaultScope,
        externalAccountName: row?.externalAccountName ?? null,
        lastSyncAt: row?.lastSyncAt ? formatStamp(row.lastSyncAt) : null,
        oauthConfigured: config.configured,
      };
    }),
  };
}

export async function loadGuardrails(db: PrismaClient, tenantId: string) {
  const store = createTenantStore(db, tenantId);
  const tenant = await store.tenant();
  const policy = readPolicy(await store.policy());
  const profiles = await store.profiles();
  const drafts = await store.drafts();
  const today = todayISO();
  const readiness = autonomyReadiness(
    drafts
      .filter((draft) => draft.reviewedAt && (draft.approvalStatus === "approved" || draft.approvalStatus === "edited_and_approved" || draft.approvalStatus === "sent"))
      .map((draft) => ({
        status: draft.approvalStatus === "sent" ? sentOrigin(draft.draftSource, draft.originalBody, draft.body) : draft.approvalStatus,
        reviewedAt: (draft.reviewedAt as Date).toISOString(),
      })),
    today,
    tenant?.autonomyThresholdPct ?? 95,
  );
  return {
    policy: serializePolicy(policy),
    autonomy: {
      ...readiness,
      enabled: Boolean(tenant?.autonomyEnabled),
      threshold: tenant?.autonomyThresholdPct ?? 95,
    },
    profiles: profiles.map((profile) => ({
      id: profile.id,
      customerName: profile.customerName,
      contactEmail: profile.contactEmail,
      paidInvoiceCount: profile.paidInvoiceCount,
      medianDaysToPay: profile.medianDaysToPay,
      slowestDaysToPay: profile.slowestDaysToPay,
      typicalDayOfMonth: profile.typicalDayOfMonth,
      confidence: profile.confidence,
      isVip: profile.isVip,
      overrideTriggerRule: profile.overrideTriggerRule,
    })),
  };
}

export async function loadInbox(db: PrismaClient, tenantId: string) {
  const store = createTenantStore(db, tenantId);
  const invoices = await store.invoices();
  const drafts = await store.drafts();
  const today = todayISO();
  const summary = summarizeAr(
    invoices.map((invoice) => ({
      status: invoice.status,
      balanceDue: invoice.balanceDue,
      isVip: invoice.customer.isVip,
      effectiveTriggerDate: invoice.effectiveTriggerDate ? calendarDate(invoice.effectiveTriggerDate) : null,
    })),
    today,
  );
  const pending = drafts.filter((draft) => draft.approvalStatus === "pending" || draft.approvalStatus === "blocked");
  const reviewed = drafts
    .filter((draft) => draft.draftSource !== "history" && draft.approvalStatus !== "pending" && draft.approvalStatus !== "blocked")
    .slice(0, 6);
  return {
    summary: {
      total: moneyBucket(summary.total),
      pastUsual: moneyBucket(summary.pastUsual),
      held: moneyBucket(summary.held),
      vip: moneyBucket(summary.vip),
    },
    drafts: pending.map(serializeDraft),
    reviewed: reviewed.map(serializeDraft),
    invoices: invoices
      .filter((invoice) => invoice.balanceDue > 0 && invoice.status !== "paid" && invoice.status !== "void")
      .map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerName: invoice.customer.customerName,
        status: invoice.status,
      })),
  };
}

export async function loadAudit(db: PrismaClient, tenantId: string) {
  const store = createTenantStore(db, tenantId);
  const rows = await store.audits(300);
  return {
    entries: rows.map((row) => {
      const payload = safePayload(row.payloadJson);
      return {
        id: row.id,
        createdAt: formatStamp(row.createdAt),
        actor: row.actor,
        eventType: row.eventType,
        entityType: row.entityType,
        entityId: row.entityId,
        summary: typeof payload.summary === "string" ? payload.summary : row.eventType,
      };
    }),
  };
}

function serializeDraft(draft: Awaited<ReturnType<ReturnType<typeof createTenantStore>["drafts"]>>[number]) {
  return {
    id: draft.id,
    stage: draft.stage,
    toEmail: draft.toEmail,
    subject: draft.subject,
    body: draft.body,
    originalBody: draft.originalBody,
    supervisorStatus: draft.supervisorStatus,
    supervisorNotes: draft.supervisorNotes,
    approvalStatus: draft.approvalStatus,
    draftSource: draft.draftSource,
    checks: parseChecks(draft.guardrailJson),
    invoiceNumber: draft.invoice.invoiceNumber,
    amount: formatMoneyPlain(draft.invoice.balanceDue, draft.invoice.currency),
    customerName: draft.invoice.customer.customerName,
    status: draft.invoice.status,
  };
}

function serializePolicy(policy: PolicyShape) {
  return {
    graceBufferBusinessDays: policy.graceBufferBusinessDays,
    minDaysBetweenInvoiceEmails: policy.minDaysBetweenInvoiceEmails,
    maxEmailsPerCustomerPerDay: policy.maxEmailsPerCustomerPerDay,
    stages: policy.stages,
  };
}

function moneyBucket(bucket: { amount: number; count: number }) {
  return { ...bucket, label: formatMoneyPlain(bucket.amount, "ZAR") };
}

function sentOrigin(source: string, original: string, body: string): "approved" | "edited_and_approved" {
  if (source === "history") return original === body ? "approved" : "edited_and_approved";
  return original === body ? "approved" : "edited_and_approved";
}

function parseChecks(value: string): { id: string; status: string; detail: string }[] {
  try {
    const parsed = JSON.parse(value) as { id: string; status: string; detail: string }[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safePayload(value: string): { summary?: string } {
  try {
    return JSON.parse(value) as { summary?: string };
  } catch {
    return {};
  }
}

function formatStamp(date: Date): string {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
