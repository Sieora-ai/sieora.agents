import type { PrismaClient } from "@prisma/client";
import { createSandboxMailSender } from "@/lib/connectors/sandbox";
import { sendGmailMessage, sendMicrosoftMessage } from "@/lib/connectors/gmail";
import type { MailSender } from "@/lib/connectors/types";
import { bookBySlug } from "@/lib/demo/books";
import { calendarDate, todayISO } from "@/lib/engines/business-days";
import { buildEditRecord } from "@/lib/engines/diff";
import { evaluateGuardrails } from "@/lib/engines/guardrails";
import { southAfricanHolidays } from "@/lib/engines/holidays";
import { effectiveTriggerDate, profilePayments } from "@/lib/engines/payment-profiler";
import { classifyReplyText, triageReply } from "@/lib/engines/reply-triage";
import { superviseDraft, supervisorNotesText } from "@/lib/engines/supervisor";
import { importAndQueue } from "@/lib/services/sync";
import { readPolicy } from "@/lib/services/policy";
import { createTenantStore } from "@/lib/tenant-store";
import type { AccessScope, Provider, ReplyClassification } from "@/lib/types";
import { isTriggerOverride } from "@/lib/types";

export type ActionResult = { ok: true; message: string; sent?: boolean } | { ok: false; status: number; message: string };

export async function connectProvider(input: {
  db: PrismaClient;
  tenantId: string;
  actor: string;
  provider: Provider;
  mode: "sandbox";
  accessScope: AccessScope;
  externalAccountName: string;
}): Promise<ActionResult> {
  const store = createTenantStore(input.db, input.tenantId);
  const saved = await store.upsertConnection(
    input.provider,
    {
      status: "connected",
      accessScope: input.accessScope,
      externalAccountName: input.externalAccountName,
      oauthMeta: JSON.stringify({ adapter: "sandbox" }),
    },
    {
      status: "connected",
      accessScope: input.accessScope,
      externalAccountName: input.externalAccountName,
      oauthMeta: JSON.stringify({ adapter: "sandbox" }),
    },
  );
  await store.writeAudit({
    actor: input.actor,
    eventType: "connection_updated",
    entityType: "connection",
    entityId: saved.id,
    payload: { summary: `Connected ${input.provider} sandbox (${input.accessScope}).`, provider: input.provider },
  });
  return { ok: true, message: `${input.provider} sandbox connected.` };
}

export async function disconnectProvider(input: {
  db: PrismaClient;
  tenantId: string;
  actor: string;
  provider: string;
}): Promise<ActionResult> {
  const store = createTenantStore(input.db, input.tenantId);
  const existing = (await store.connections()).find((row) => row.provider === input.provider);
  if (!existing) return { ok: false, status: 404, message: "Connection not found." };
  await store.upsertConnection(
    input.provider,
    {
      status: "disconnected",
      accessScope: existing.accessScope,
      oauthMeta: "{}",
      externalAccountName: null,
    },
    { status: "disconnected", oauthMeta: "{}", externalAccountName: null },
  );
  await store.writeAudit({
    actor: input.actor,
    eventType: "connection_updated",
    entityType: "connection",
    entityId: existing.id,
    payload: { summary: `Disconnected ${input.provider}.`, provider: input.provider },
  });
  return { ok: true, message: `${input.provider} disconnected.` };
}

export async function runSync(input: {
  db: PrismaClient;
  tenantId: string;
  tenantSlug: string;
  actor: string;
  provider?: string;
}): Promise<ActionResult & { result?: { customers: number; invoices: number; queued: number; skipped: number } }> {
  const book = bookBySlug(input.tenantSlug);
  if (!book) return { ok: false, status: 400, message: "This tenant has no sandbox dataset." };
  if (input.provider && input.provider !== book.accountingProvider) {
    return { ok: false, status: 400, message: "Run sync on the connected accounting ledger." };
  }
  const store = createTenantStore(input.db, input.tenantId);
  const connection = (await store.connections()).find((row) => row.provider === book.accountingProvider);
  if (!connection || connection.status !== "connected") {
    return { ok: false, status: 400, message: "Connect an accounting ledger before syncing." };
  }
  const result = await importAndQueue({
    db: input.db,
    tenantId: input.tenantId,
    book,
    today: todayISO(),
    actor: input.actor,
  });
  return {
    ok: true,
    message: `Synced ${result.invoices} invoices. Queued ${result.queued} new reminder${result.queued === 1 ? "" : "s"}.`,
    result,
  };
}

export async function setKillSwitch(input: {
  db: PrismaClient;
  tenantId: string;
  actor: string;
  enabled: boolean;
}): Promise<ActionResult> {
  const store = createTenantStore(input.db, input.tenantId);
  await store.updateTenant({ killSwitchEnabled: input.enabled });
  await store.writeAudit({
    actor: input.actor,
    eventType: "kill_switch_toggled",
    entityType: "tenant",
    entityId: input.tenantId,
    payload: {
      summary: input.enabled ? "Kill switch turned on. Reminders are blocked." : "Kill switch turned off.",
      enabled: input.enabled,
    },
  });
  return { ok: true, message: input.enabled ? "Kill switch is on." : "Kill switch is off." };
}

export async function updateProfileSettings(input: {
  db: PrismaClient;
  tenantId: string;
  actor: string;
  profileId: string;
  isVip?: boolean;
  overrideTriggerRule?: string | null;
}): Promise<ActionResult> {
  const store = createTenantStore(input.db, input.tenantId);
  const profiles = await store.profiles();
  const profile = profiles.find((row) => row.id === input.profileId);
  if (!profile) return { ok: false, status: 404, message: "Customer not found." };
  const override = input.overrideTriggerRule === undefined ? profile.overrideTriggerRule : input.overrideTriggerRule || null;
  if (override && !isTriggerOverride(override)) {
    return { ok: false, status: 400, message: "Override must be use_due_date or allow_pre_due." };
  }
  await store.updateProfile(profile.id, {
    ...(input.isVip === undefined ? {} : { isVip: input.isVip }),
    overrideTriggerRule: override,
  });
  if (input.isVip) {
    const invoices = await store.invoices();
    const ids = invoices.filter((invoice) => invoice.customerProfileId === profile.id).map((invoice) => invoice.id);
    for (const invoiceId of ids) {
      await store.updateDrafts({ invoiceId, approvalStatus: "pending" }, { approvalStatus: "blocked", supervisorNotes: "VIP customers are manual review only." });
    }
  }
  await refreshTriggers(input.db, input.tenantId);
  await store.writeAudit({
    actor: input.actor,
    eventType: "profile_updated",
    entityType: "customer_payment_profile",
    entityId: profile.id,
    payload: {
      summary: `${profile.customerName}: VIP ${input.isVip ?? profile.isVip ? "on" : "off"}, override ${override ?? "default"}.`,
    },
  });
  return { ok: true, message: "Customer profile updated." };
}

export async function savePolicy(input: {
  db: PrismaClient;
  tenantId: string;
  actor: string;
  graceBufferBusinessDays: number;
  minDaysBetweenInvoiceEmails: number;
  maxEmailsPerCustomerPerDay: number;
  stages: { stage: number; daysAfterTrigger: number; label: string }[];
}): Promise<ActionResult> {
  const store = createTenantStore(input.db, input.tenantId);
  const current = readPolicy(await store.policy());
  await store.upsertPolicy(
    {
      graceBufferBusinessDays: input.graceBufferBusinessDays,
      minDaysBetweenInvoiceEmails: input.minDaysBetweenInvoiceEmails,
      maxEmailsPerCustomerPerDay: input.maxEmailsPerCustomerPerDay,
      stagesJson: JSON.stringify(input.stages),
      defaultTemplatesJson: JSON.stringify(current.templates),
    },
    {
      graceBufferBusinessDays: input.graceBufferBusinessDays,
      minDaysBetweenInvoiceEmails: input.minDaysBetweenInvoiceEmails,
      maxEmailsPerCustomerPerDay: input.maxEmailsPerCustomerPerDay,
      stagesJson: JSON.stringify(input.stages),
    },
  );
  await refreshTriggers(input.db, input.tenantId);
  await store.writeAudit({
    actor: input.actor,
    eventType: "policy_updated",
    entityType: "reminder_policy",
    entityId: input.tenantId,
    payload: {
      summary: `Policy saved. Grace ${input.graceBufferBusinessDays} business days, minimum gap ${input.minDaysBetweenInvoiceEmails}, daily cap ${input.maxEmailsPerCustomerPerDay}.`,
    },
  });
  return { ok: true, message: "Guardrails saved." };
}

export async function decideDraft(input: {
  db: PrismaClient;
  tenantId: string;
  tenantSlug: string;
  actor: string;
  draftId: string;
  decision: "approve" | "edit" | "skip";
  body?: string;
}): Promise<ActionResult> {
  const store = createTenantStore(input.db, input.tenantId);
  const draft = await store.draft(input.draftId);
  if (!draft) return { ok: false, status: 404, message: "Draft not found." };
  if (draft.approvalStatus !== "pending" && draft.approvalStatus !== "blocked") {
    return { ok: false, status: 409, message: "This draft has already been reviewed." };
  }
  const tenant = await store.tenant();
  if (!tenant) return { ok: false, status: 404, message: "Tenant not found." };

  if (input.decision === "skip") {
    await store.updateDraft(draft.id, { approvalStatus: "skipped", reviewedBy: input.actor, reviewedAt: new Date() });
    await store.writeAudit({
      actor: input.actor,
      eventType: "draft_skipped",
      entityType: "draft_queue",
      entityId: draft.id,
      payload: { summary: `Skipped reminder for ${draft.invoice.invoiceNumber}.` },
    });
    return { ok: true, message: "Reminder skipped." };
  }

  const body = input.decision === "edit" ? (input.body ?? "").trim() : draft.body;
  if (input.decision === "edit" && body === draft.body) {
    return { ok: false, status: 400, message: "Change the draft before using Edit & Approve." };
  }
  const supervisor = superviseDraft({
    subject: draft.subject,
    body,
    invoiceNumber: draft.invoice.invoiceNumber,
    amountDue: draft.invoice.balanceDue,
    currency: draft.invoice.currency,
  });
  if (supervisor.status === "flagged") {
    return { ok: false, status: 422, message: supervisorNotesText(supervisor) };
  }

  if (tenant.killSwitchEnabled) {
    await store.writeAudit({
      actor: input.actor,
      eventType: "draft_blocked",
      entityType: "draft_queue",
      entityId: draft.id,
      payload: { summary: `Kill switch blocked approval of ${draft.invoice.invoiceNumber}.` },
    });
    return { ok: false, status: 409, message: "Kill switch is on. Sieora will not approve or send this reminder." };
  }

  const today = todayISO();
  const policy = readPolicy(await store.policy());
  const drafts = await store.drafts();
  const emailsToday = drafts.filter((row) => {
    if (row.id === draft.id) return false;
    if (row.invoice.customerProfileId !== draft.invoice.customerProfileId) return false;
    return row.sentAt != null && calendarDate(row.sentAt) === today;
  }).length;
  const guardrail = evaluateGuardrails({
    today,
    killSwitchEnabled: false,
    invoice: {
      status: draft.invoice.status,
      balanceDue: draft.invoice.balanceDue,
      pauseUntil: draft.invoice.pauseUntil ? calendarDate(draft.invoice.pauseUntil) : null,
      effectiveTriggerDate: draft.invoice.effectiveTriggerDate ? calendarDate(draft.invoice.effectiveTriggerDate) : null,
      lastRemindedAt: draft.invoice.lastRemindedAt ? calendarDate(draft.invoice.lastRemindedAt) : null,
    },
    customer: {
      isVip: draft.invoice.customer.isVip,
      overrideTriggerRule: draft.invoice.customer.overrideTriggerRule,
    },
    policy,
    emailsToCustomerToday: emailsToday,
  });
  if (guardrail.outcome !== "allow") {
    const detail = guardrail.checks.find((check) => check.status === "failed")?.detail ?? "Guardrails blocked this reminder.";
    await store.writeAudit({
      actor: input.actor,
      eventType: "draft_blocked",
      entityType: "draft_queue",
      entityId: draft.id,
      payload: { summary: `${draft.invoice.invoiceNumber}: ${detail}` },
    });
    return { ok: false, status: 409, message: detail };
  }

  const edited = input.decision === "edit";
  const approvalStatus = edited ? "edited_and_approved" : "approved";
  if (edited) {
    const record = buildEditRecord(draft.originalBody, body);
    await store.createRegression({
      draftId: draft.id,
      originalBody: draft.originalBody,
      editedBody: body,
      diffJson: JSON.stringify(record.diff),
    });
  }

  const mail = await mailSender(store, input.tenantSlug);
  let sent = false;
  let providerMessageId: string | null = null;
  if (mail?.canSend) {
    const result = await mail.send({ to: draft.toEmail, subject: draft.subject, body });
    sent = true;
    providerMessageId = result.providerMessageId;
  }

  await store.updateDraft(draft.id, {
    body,
    supervisorStatus: "passed",
    supervisorNotes: supervisorNotesText(supervisor),
    approvalStatus: sent ? "sent" : approvalStatus,
    reviewedBy: input.actor,
    reviewedAt: new Date(),
    sentAt: sent ? new Date() : null,
  });

  if (sent) {
    await store.updateInvoice(draft.invoiceId, {
      lastRemindedAt: new Date(),
      reminderStage: Math.max(draft.invoice.reminderStage, draft.stage),
    });
  }

  const eventType = sent ? "draft_sent" : edited ? "draft_edited" : "draft_approved";
  const message = sent
    ? mail?.mode === "sandbox"
      ? "Approved and recorded in the sandbox. No email was delivered."
      : "Approved and sent."
    : edited
      ? "Edit saved and approved. The email connection cannot send, so nothing was delivered."
      : "Approved. The email connection cannot send, so nothing was delivered.";
  await store.writeAudit({
    actor: input.actor,
    eventType,
    entityType: "draft_queue",
    entityId: draft.id,
    payload: {
      summary: `${draft.invoice.invoiceNumber}: ${message}`,
      providerMessageId,
      edited,
    },
  });
  return { ok: true, message, sent };
}

export async function simulateReply(input: {
  db: PrismaClient;
  tenantId: string;
  actor: string;
  invoiceId: string;
  text: string;
}): Promise<ActionResult & { classification?: ReplyClassification; actionTaken?: string }> {
  const store = createTenantStore(input.db, input.tenantId);
  const invoice = await store.invoice(input.invoiceId);
  if (!invoice) return { ok: false, status: 404, message: "Invoice not found." };
  const classified = classifyReplyText(input.text);
  const triage = triageReply({
    classification: classified.classification,
    today: todayISO(),
    promisedDate: classified.promisedDate,
    returnDate: classified.returnDate,
    holidays: southAfricanHolidays,
  });
  if (triage.invoicePatch.status || triage.invoicePatch.pauseUntil !== undefined) {
    await store.updateInvoice(invoice.id, {
      ...(triage.invoicePatch.status ? { status: triage.invoicePatch.status } : {}),
      ...(triage.invoicePatch.pauseUntil !== undefined
        ? { pauseUntil: triage.invoicePatch.pauseUntil ? asDate(triage.invoicePatch.pauseUntil) : null }
        : {}),
    });
  }
  if (triage.cancelPendingDrafts) {
    await store.updateDrafts(
      { invoiceId: invoice.id, approvalStatus: "pending" },
      { approvalStatus: "blocked", supervisorNotes: "Reply triage stopped this reminder." },
    );
  }
  await store.createReply({
    invoiceId: invoice.id,
    fromEmail: invoice.customer.contactEmail,
    snippet: input.text.slice(0, 500),
    classification: triage.classification,
    actionTaken: triage.actionTaken,
  });
  await store.writeAudit({
    actor: input.actor,
    eventType: "reply_triaged",
    entityType: "invoice",
    entityId: invoice.id,
    payload: {
      summary: `${invoice.invoiceNumber}: ${triage.classification.replaceAll("_", " ")} → ${triage.actionTaken.replaceAll("_", " ")}.`,
      classification: triage.classification,
      actionTaken: triage.actionTaken,
      escalateToHuman: triage.escalateToHuman,
      autoReply: triage.autoReply,
    },
  });
  return {
    ok: true,
    message: `${triage.classification.replaceAll("_", " ")}: ${triage.actionTaken.replaceAll("_", " ")}.`,
    classification: triage.classification,
    actionTaken: triage.actionTaken,
  };
}

async function refreshTriggers(db: PrismaClient, tenantId: string) {
  const store = createTenantStore(db, tenantId);
  const policy = readPolicy(await store.policy());
  const invoices = await store.invoices();
  const groups = new Map<string, typeof invoices>();
  for (const invoice of invoices) {
    const list = groups.get(invoice.customerProfileId) ?? [];
    list.push(invoice);
    groups.set(invoice.customerProfileId, list);
  }
  const today = todayISO();
  for (const rows of groups.values()) {
    const customer = rows[0]?.customer;
    if (!customer) continue;
    const profile = profilePayments(
      rows
        .filter((invoice) => invoice.status === "paid" && invoice.paidAt)
        .map((invoice) => ({
          issueDate: calendarDate(invoice.issueDate),
          paidDate: calendarDate(invoice.paidAt as Date),
        })),
      today,
    );
    for (const invoice of rows) {
      if (invoice.status === "paid" || invoice.status === "void") continue;
      const trigger = effectiveTriggerDate({
        issueDate: calendarDate(invoice.issueDate),
        dueDate: calendarDate(invoice.dueDate),
        medianDaysToPay: profile.medianDaysToPay,
        confidence: profile.confidence,
        graceBufferBusinessDays: policy.graceBufferBusinessDays,
        overrideTriggerRule: customer.overrideTriggerRule,
        holidays: southAfricanHolidays,
      });
      await store.updateInvoice(invoice.id, { effectiveTriggerDate: asDate(trigger.date) });
    }
  }
}

async function mailSender(
  store: ReturnType<typeof createTenantStore>,
  tenantSlug: string,
): Promise<MailSender | null> {
  const book = bookBySlug(tenantSlug);
  const connections = await store.connections();
  const email = connections.find((row) => row.provider === "gmail" || row.provider === "microsoft365");
  const preferred = book ? connections.find((row) => row.provider === book.emailProvider) ?? email : email;
  if (!preferred || preferred.status !== "connected") return null;
  const scope: AccessScope = preferred.accessScope === "draft_and_send" ? "draft_and_send" : "read_only";
  const meta = parseMeta(preferred.oauthMeta);
  if (scope !== "draft_and_send") {
    return createSandboxMailSender(preferred.provider as Provider, scope);
  }
  if (meta.adapter === "sandbox" || !meta.accessToken) {
    return createSandboxMailSender(preferred.provider as Provider, scope);
  }
  if (preferred.provider === "gmail") {
    return {
      provider: "gmail",
      scope,
      canSend: true,
      mode: "live",
      send: (message) => sendGmailMessage(meta.accessToken as string, message),
    };
  }
  if (preferred.provider === "microsoft365") {
    return {
      provider: "microsoft365",
      scope,
      canSend: true,
      mode: "live",
      send: (message) => sendMicrosoftMessage(meta.accessToken as string, message),
    };
  }
  return createSandboxMailSender(preferred.provider as Provider, scope);
}

function parseMeta(value: string): { adapter?: string; accessToken?: string } {
  try {
    return JSON.parse(value) as { adapter?: string; accessToken?: string };
  } catch {
    return {};
  }
}

function asDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}
