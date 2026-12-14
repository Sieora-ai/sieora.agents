import { PrismaClient } from "@prisma/client";
import { TENANT_BOOKS } from "../src/lib/demo/books";
import { DEMO_USERS } from "../src/lib/demo/users";
import { addCalendarDays, todayISO } from "../src/lib/engines/business-days";
import { triageReply } from "../src/lib/engines/reply-triage";
import { southAfricanHolidays } from "../src/lib/engines/holidays";
import { formatMoneyPlain } from "../src/lib/money";
import { policyCreateData, defaultPolicy } from "../src/lib/services/policy";
import { importAccounting, queueReminders } from "../src/lib/services/sync";
import { createTenantStore } from "../src/lib/tenant-store";
import { PROVIDERS } from "../src/lib/types";

const prisma = new PrismaClient();

async function main() {
  const today = todayISO();
  const tenants = new Map<string, { id: string; name: string }>();

  for (const book of TENANT_BOOKS) {
    const tenant = await prisma.tenant.upsert({
      where: { slug: book.slug },
      update: { name: book.name },
      create: {
        name: book.name,
        slug: book.slug,
        killSwitchEnabled: false,
        autonomyEnabled: false,
        autonomyThresholdPct: 95,
      },
    });
    tenants.set(book.slug, { id: tenant.id, name: tenant.name });
    const store = createTenantStore(prisma, tenant.id);
    const policy = defaultPolicy();
    policy.graceBufferBusinessDays = book.graceBufferBusinessDays;
    policy.minDaysBetweenInvoiceEmails = book.minDaysBetweenInvoiceEmails;
    policy.maxEmailsPerCustomerPerDay = book.maxEmailsPerCustomerPerDay;
    const policyData = policyCreateData(policy);
    await store.upsertPolicy(policyData, policyData);

    for (const provider of PROVIDERS) {
      const connected = provider === book.accountingProvider || provider === book.emailProvider;
      const accessScope = provider === book.emailProvider ? "draft_and_send" : "read_only";
      const externalAccountName = provider === book.accountingProvider
        ? book.accountingAccountName
        : provider === book.emailProvider
          ? book.emailAccountName
          : null;
      await store.upsertConnection(
        provider,
        {
          status: connected ? "connected" : "disconnected",
          accessScope,
          externalAccountName,
          oauthMeta: connected ? JSON.stringify({ adapter: "sandbox" }) : "{}",
        },
        connected
          ? {
              status: "connected",
              accessScope,
              externalAccountName,
              oauthMeta: JSON.stringify({ adapter: "sandbox" }),
            }
          : {},
      );
    }

    await importAccounting({
      db: prisma,
      tenantId: tenant.id,
      book,
      today,
      actor: "Sieora seed",
    });
    await applyScriptedReplies(tenant.id, book, today);
    await queueReminders({
      db: prisma,
      tenantId: tenant.id,
      book,
      today,
      actor: "Sieora seed",
    });
    await seedAutonomySamples(tenant.id, tenant.name, today);
  }

  for (const user of DEMO_USERS) {
    const saved = await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name },
      create: { email: user.email, name: user.name },
    });
    for (const slug of user.tenants) {
      const tenant = tenants.get(slug);
      if (!tenant) continue;
      await prisma.membership.upsert({
        where: { userId_tenantId: { userId: saved.id, tenantId: tenant.id } },
        update: {},
        create: { userId: saved.id, tenantId: tenant.id, role: "admin" },
      });
    }
  }

  console.log("Sieora seed complete.");
  for (const user of DEMO_USERS) {
    console.log(`  ${user.email} — ${user.blurb}`);
  }
}

async function applyScriptedReplies(
  tenantId: string,
  book: (typeof TENANT_BOOKS)[number],
  today: string,
) {
  const store = createTenantStore(prisma, tenantId);
  const invoices = await store.invoices();
  const replies = await store.replies();
  for (const reply of book.scriptedReplies) {
    const invoice = invoices.find((row) => row.invoiceNumber === reply.invoiceNumber);
    if (!invoice) continue;
    if (replies.some((row) => row.invoiceId === invoice.id && row.classification === reply.classification)) continue;
    const triage = triageReply({
      classification: reply.classification,
      today,
      promisedDate: reply.promisedOffset == null ? null : addCalendarDays(today, reply.promisedOffset),
      returnDate: reply.returnOffset == null ? null : addCalendarDays(today, reply.returnOffset),
      holidays: southAfricanHolidays,
    });
    await store.updateInvoice(invoice.id, {
      ...(triage.invoicePatch.status ? { status: triage.invoicePatch.status } : {}),
      ...(triage.invoicePatch.pauseUntil !== undefined
        ? { pauseUntil: triage.invoicePatch.pauseUntil ? new Date(`${triage.invoicePatch.pauseUntil}T00:00:00.000Z`) : null }
        : {}),
    });
    await store.createReply({
      invoiceId: invoice.id,
      fromEmail: invoice.customer.contactEmail,
      snippet: reply.snippet,
      classification: triage.classification,
      actionTaken: triage.actionTaken,
    });
    await store.writeAudit({
      actor: "Sieora seed",
      eventType: "reply_triaged",
      entityType: "invoice",
      entityId: invoice.id,
      payload: {
        summary: `${invoice.invoiceNumber}: ${triage.classification.replaceAll("_", " ")} → ${triage.actionTaken.replaceAll("_", " ")}.`,
      },
    });
  }
}

async function seedAutonomySamples(tenantId: string, tenantName: string, today: string) {
  const store = createTenantStore(prisma, tenantId);
  const existing = await store.audits(20);
  if (existing.some((row) => row.eventType === "seed_marker")) return;
  const invoices = await store.invoices();
  const paid = invoices.find((invoice) => invoice.status === "paid");
  if (!paid) return;
  for (let index = 0; index < 10; index += 1) {
    const edited = index >= 8;
    const amount = formatMoneyPlain(paid.totalAmount, paid.currency);
    const original = `Hello ${paid.customer.customerName},\n\nInvoice ${paid.invoiceNumber} for ${amount} is a past approval sample.\n\nThank you,\n${tenantName} collections`;
    const body = edited ? original.replace("Thank you,", "Please send remittance advice with the payment.\n\nThank you,") : original;
    const reviewedAt = new Date(`${addCalendarDays(today, -(index + 1))}T10:00:00.000Z`);
    await store.createDraft({
      invoiceId: paid.id,
      stage: 1,
      toEmail: paid.customer.contactEmail,
      subject: `Invoice ${paid.invoiceNumber} from ${tenantName}`,
      body,
      originalBody: original,
      supervisorStatus: "passed",
      supervisorNotes: "Passed tone, invoice number, amount, and capability checks.",
      approvalStatus: edited ? "edited_and_approved" : "approved",
      reviewedBy: "Sieora seed",
      reviewedAt,
      sentAt: reviewedAt,
      draftSource: "history",
      guardrailJson: "[]",
    });
  }
  await store.writeAudit({
    actor: "Sieora seed",
    eventType: "seed_marker",
    entityType: "tenant",
    entityId: tenantId,
    payload: { summary: "Loaded 10 historical approvals so the autonomy meter has a 14-day sample (80% unedited)." },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
