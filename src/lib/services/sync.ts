import type { PrismaClient } from "@prisma/client";
import { createQuickbooksConnector } from "@/lib/connectors/quickbooks";
import { fetchNangoAccessToken } from "@/lib/connectors/nango";
import { createSandboxConnector } from "@/lib/connectors/sandbox";
import { assertReadOnlyConnector, type AccountingConnector, type ExternalInvoice } from "@/lib/connectors/types";
import type { TenantBook } from "@/lib/demo/books";
import { addCalendarDays, calendarDate, type HolidaySet } from "@/lib/engines/business-days";
import { nextDueStage } from "@/lib/engines/cadence";
import { composeReminder } from "@/lib/engines/drafter";
import { southAfricanHolidays } from "@/lib/engines/holidays";
import { createLlmClient } from "@/lib/engines/llm";
import { planQueue, type QueueItem } from "@/lib/engines/plan-queue";
import { effectiveTriggerDate, profilePayments } from "@/lib/engines/payment-profiler";
import { supervisorNotesText } from "@/lib/engines/supervisor";
import { createTenantStore } from "@/lib/tenant-store";
import { readPolicy } from "@/lib/services/policy";

type OAuthMeta = {
  adapter?: string;
  accessToken?: string;
  realmId?: string;
  environment?: string;
  nangoProviderConfigKey?: string;
  nangoConnectionId?: string;
};

export type SyncResult = {
  customers: number;
  invoices: number;
  queued: number;
  skipped: number;
};

export async function importAndQueue(input: {
  db: PrismaClient;
  tenantId: string;
  book: TenantBook;
  today: string;
  actor: string;
  holidays?: HolidaySet;
}): Promise<SyncResult> {
  const imported = await importAccounting(input);
  const queued = await queueReminders(input);
  return { ...imported, ...queued };
}

export async function importAccounting(input: {
  db: PrismaClient;
  tenantId: string;
  book: TenantBook;
  today: string;
  actor: string;
  holidays?: HolidaySet;
}): Promise<{ customers: number; invoices: number }> {
  const store = createTenantStore(input.db, input.tenantId);
  const connection = (await store.connections()).find((row) => row.provider === input.book.accountingProvider);
  const connector = await resolveAccountingConnector(connection?.oauthMeta ?? "{}", input.book, input.today);
  assertReadOnlyConnector(connector);
  const [customers, invoices] = await Promise.all([connector.listCustomers(), connector.listInvoices()]);
  const existingProfiles = await store.profiles();
  const profileByExternal = new Map(existingProfiles.map((profile) => [profile.externalCustomerId, profile]));

  for (const customer of customers) {
    const spec = input.book.customers.find((row) => row.externalCustomerId === customer.externalCustomerId);
    const existing = profileByExternal.get(customer.externalCustomerId);
    const saved = await store.upsertProfile(
      customer.externalCustomerId,
      {
        customerName: customer.customerName,
        contactEmail: customer.contactEmail,
        confidence: "low",
        isVip: Boolean(spec?.isVip),
        paidInvoiceCount: 0,
      },
      {
        customerName: customer.customerName,
        contactEmail: customer.contactEmail,
      },
    );
    profileByExternal.set(customer.externalCustomerId, existing ? { ...existing, ...saved } : saved);
  }

  const existingInvoices = await store.invoices();
  const invoiceByExternal = new Map(existingInvoices.map((invoice) => [invoice.externalInvoiceId, invoice]));
  const hints = new Map(input.book.openInvoices.map((invoice) => [invoice.externalInvoiceId, invoice]));

  for (const external of invoices) {
    const profile = profileByExternal.get(external.externalCustomerId);
    if (!profile) continue;
    const existing = invoiceByExternal.get(external.externalInvoiceId);
    if (!existing) {
      const hint = hints.get(external.externalInvoiceId);
      const created = await store.upsertInvoice(external.externalInvoiceId, createInvoiceData(external, profile.id, hint, input.today), {});
      invoiceByExternal.set(external.externalInvoiceId, { ...created, customer: profile });
      continue;
    }
    const ledgerPaid = external.status === "paid" || external.balanceDue <= 0;
    let status = existing.status;
    let pauseUntil = existing.pauseUntil;
    let paidAt = existing.paidAt;
    if (ledgerPaid) {
      status = "paid";
      pauseUntil = null;
      paidAt = external.paidAt ? asDate(external.paidAt) : existing.paidAt ?? asDate(input.today);
    } else if (status === "disputed" || status === "void") {
      // Local workflow status stays until a person clears it.
    } else if (status === "paused") {
      const until = pauseUntil ? calendarDate(pauseUntil) : null;
      if (!until || input.today > until) status = "open";
    } else {
      status = "open";
    }
    await store.updateInvoice(existing.id, {
      invoiceNumber: external.invoiceNumber,
      totalAmount: external.totalAmount,
      balanceDue: ledgerPaid ? 0 : external.balanceDue,
      issueDate: asDate(external.issueDate),
      dueDate: asDate(external.dueDate),
      currency: external.currency,
      status,
      pauseUntil,
      paidAt,
    });
  }

  await recomputeProfilesAndTriggers(store, input.today, input.holidays ?? southAfricanHolidays);

  if (connection) {
    await store.upsertConnection(connection.provider, {
      status: connection.status,
      accessScope: connection.accessScope,
      oauthMeta: connection.oauthMeta,
    }, { lastSyncAt: new Date() });
  }

  await store.writeAudit({
    actor: input.actor,
    eventType: "sync_completed",
    entityType: "connection",
    entityId: connection?.id ?? input.book.accountingProvider,
    payload: {
      summary: `Read-only sync imported ${customers.length} customers and ${invoices.length} invoices.`,
      customers: customers.length,
      invoices: invoices.length,
      provider: connector.provider,
      mode: connector.mode,
    },
  });

  return { customers: customers.length, invoices: invoices.length };
}

export async function queueReminders(input: {
  db: PrismaClient;
  tenantId: string;
  book: TenantBook;
  today: string;
  actor: string;
}): Promise<{ queued: number; skipped: number }> {
  const store = createTenantStore(input.db, input.tenantId);
  const tenant = await store.tenant();
  if (!tenant) throw new Error("Tenant not found");
  const policy = readPolicy(await store.policy());
  const invoices = await store.invoices();
  const drafts = await store.drafts();
  const emailsToday: Record<string, number> = {};

  for (const draft of drafts) {
    const customerId = draft.invoice.customerProfileId;
    const sentToday = draft.sentAt && calendarDate(draft.sentAt) === input.today;
    const pendingToday = draft.approvalStatus === "pending" && calendarDate(draft.createdAt) === input.today;
    if (sentToday || pendingToday) emailsToday[customerId] = (emailsToday[customerId] ?? 0) + 1;
  }

  const candidates = invoices
    .filter((invoice) => invoice.balanceDue > 0 && invoice.status !== "paid" && invoice.status !== "void")
    .sort((a, b) => b.balanceDue - a.balanceDue);

  const items: QueueItem[] = candidates.map((invoice) => {
    const trigger = invoice.effectiveTriggerDate ? calendarDate(invoice.effectiveTriggerDate) : null;
    return {
      id: invoice.id,
      customerId: invoice.customerProfileId,
      stage: trigger
        ? nextDueStage({
            today: input.today,
            effectiveTriggerDate: trigger,
            reminderStage: invoice.reminderStage,
            stages: policy.stages,
          })
        : null,
      today: input.today,
      killSwitchEnabled: tenant.killSwitchEnabled,
      invoice: {
        status: invoice.status,
        balanceDue: invoice.balanceDue,
        pauseUntil: invoice.pauseUntil ? calendarDate(invoice.pauseUntil) : null,
        effectiveTriggerDate: trigger,
        lastRemindedAt: invoice.lastRemindedAt ? calendarDate(invoice.lastRemindedAt) : null,
      },
      customer: { isVip: invoice.customer.isVip, overrideTriggerRule: invoice.customer.overrideTriggerRule },
      policy: {
        minDaysBetweenInvoiceEmails: policy.minDaysBetweenInvoiceEmails,
        maxEmailsPerCustomerPerDay: policy.maxEmailsPerCustomerPerDay,
      },
    };
  });

  const plans = planQueue(items, emailsToday);
  const llm = createLlmClient();
  let queued = 0;
  let skipped = 0;

  for (const plan of plans) {
    const invoice = candidates.find((row) => row.id === plan.id);
    if (!invoice) continue;
    if (plan.action === "skip" || plan.stage == null) {
      skipped += 1;
      await store.writeAudit({
        actor: input.actor,
        eventType: "guardrail_decision",
        entityType: "invoice",
        entityId: invoice.id,
        payload: {
          summary: `${invoice.invoiceNumber}: ${plan.reason}`,
          outcome: plan.guardrail.outcome,
          failedCheck: plan.guardrail.failedCheck,
        },
      });
      continue;
    }

    const existing = await store.draftsForInvoiceStage(invoice.id, plan.stage);
    if (existing.length > 0) {
      skipped += 1;
      continue;
    }

    const stage = policy.stages.find((row) => row.stage === plan.stage) ?? {
      stage: plan.stage,
      daysAfterTrigger: 0,
      label: plan.stageLabel ?? `Stage ${plan.stage}`,
    };
    const draft = await composeReminder(
      {
        tenantName: tenant.name,
        customerName: invoice.customer.customerName,
        contactEmail: invoice.customer.contactEmail,
        invoiceNumber: invoice.invoiceNumber,
        currency: invoice.currency,
        amountDue: invoice.balanceDue,
        issueDate: calendarDate(invoice.issueDate),
        dueDate: calendarDate(invoice.dueDate),
        stage,
        templates: policy.templates,
      },
      llm,
    );
    await store.createDraft({
      invoiceId: invoice.id,
      stage: plan.stage,
      toEmail: draft.toEmail,
      subject: draft.subject,
      body: draft.body,
      originalBody: draft.body,
      supervisorStatus: draft.supervisor.status,
      supervisorNotes: supervisorNotesText(draft.supervisor),
      approvalStatus: draft.supervisor.status === "passed" ? "pending" : "blocked",
      guardrailJson: JSON.stringify(plan.guardrail.checks),
      draftSource: draft.source,
    });
    queued += 1;
    await store.writeAudit({
      actor: input.actor,
      eventType: "draft_queued",
      entityType: "invoice",
      entityId: invoice.id,
      payload: {
        summary: `${invoice.invoiceNumber}: queued stage ${plan.stage} (${plan.stageLabel}).`,
        stage: plan.stage,
        supervisor: draft.supervisor.status,
      },
    });
  }

  return { queued, skipped };
}

async function recomputeProfilesAndTriggers(
  store: ReturnType<typeof createTenantStore>,
  today: string,
  holidays: HolidaySet,
) {
  const policy = readPolicy(await store.policy());
  const invoices = await store.invoices();
  const byCustomer = new Map<string, typeof invoices>();
  for (const invoice of invoices) {
    const list = byCustomer.get(invoice.customerProfileId) ?? [];
    list.push(invoice);
    byCustomer.set(invoice.customerProfileId, list);
  }

  for (const [customerId, rows] of byCustomer) {
    const customer = rows[0]?.customer;
    if (!customer) continue;
    const payments = rows
      .filter((invoice) => invoice.status === "paid" && invoice.paidAt)
      .map((invoice) => ({
        issueDate: calendarDate(invoice.issueDate),
        paidDate: calendarDate(invoice.paidAt as Date),
      }));
    const profile = profilePayments(payments, today);
    await store.updateProfile(customerId, {
      paidInvoiceCount: profile.paidInvoiceCount,
      medianDaysToPay: profile.medianDaysToPay,
      slowestDaysToPay: profile.slowestDaysToPay,
      typicalDayOfMonth: profile.typicalDayOfMonth,
      confidence: profile.confidence,
    });

    for (const invoice of rows) {
      if (invoice.status === "paid" || invoice.status === "void") continue;
      const trigger = effectiveTriggerDate({
        issueDate: calendarDate(invoice.issueDate),
        dueDate: calendarDate(invoice.dueDate),
        medianDaysToPay: profile.medianDaysToPay,
        confidence: profile.confidence,
        graceBufferBusinessDays: policy.graceBufferBusinessDays,
        overrideTriggerRule: customer.overrideTriggerRule,
        holidays,
      });
      await store.updateInvoice(invoice.id, { effectiveTriggerDate: asDate(trigger.date) });
    }
  }
}

function createInvoiceData(
  external: ExternalInvoice,
  customerProfileId: string,
  hint: TenantBook["openInvoices"][number] | undefined,
  today: string,
) {
  const ledgerPaid = external.status === "paid" || external.balanceDue <= 0;
  return {
    invoiceNumber: external.invoiceNumber,
    customerProfileId,
    currency: external.currency,
    totalAmount: external.totalAmount,
    balanceDue: ledgerPaid ? 0 : external.balanceDue,
    issueDate: asDate(external.issueDate),
    dueDate: asDate(external.dueDate),
    status: ledgerPaid ? "paid" : "open",
    paidAt: external.paidAt ? asDate(external.paidAt) : null,
    reminderStage: hint?.reminderStage ?? 0,
    lastRemindedAt: hint?.lastRemindedOffset == null ? null : asDate(addCalendarDays(today, hint.lastRemindedOffset)),
  };
}

async function resolveAccountingConnector(oauthMeta: string, book: TenantBook, today: string): Promise<AccountingConnector> {
  const meta = parseMeta(oauthMeta);
  if (meta.adapter === "nango" && meta.nangoProviderConfigKey && meta.nangoConnectionId) {
    const token = await fetchNangoAccessToken(process.env, {
      providerConfigKey: meta.nangoProviderConfigKey,
      connectionId: meta.nangoConnectionId,
    });
    if (token && book.accountingProvider === "quickbooks" && meta.realmId) {
      return createQuickbooksConnector({
        accessToken: token,
        realmId: meta.realmId,
        environment: meta.environment,
      });
    }
  }
  if (meta.adapter === "oauth" && meta.accessToken && book.accountingProvider === "quickbooks" && meta.realmId) {
    return createQuickbooksConnector({
      accessToken: meta.accessToken,
      realmId: meta.realmId,
      environment: meta.environment,
    });
  }
  if (meta.adapter === "sandbox" || meta.adapter == null) {
    return createSandboxConnector(book, today);
  }
  throw new Error("This connection has no usable credentials. Connect the sandbox or finish OAuth.");
}

function parseMeta(value: string): OAuthMeta {
  try {
    const parsed = JSON.parse(value) as OAuthMeta;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function asDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}
