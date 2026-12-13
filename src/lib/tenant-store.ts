import type { Prisma, PrismaClient } from "@prisma/client";

export function createTenantStore(db: PrismaClient, tenantId: string) {
  const scoped = tenantId.trim();
  if (!scoped) {
    throw new Error("tenant_id is required");
  }

  return {
    tenantId: scoped,

    tenant() {
      return db.tenant.findFirst({ where: { id: scoped } });
    },

    updateTenant(data: Prisma.TenantUpdateInput) {
      return db.tenant.updateMany({ where: { id: scoped }, data });
    },

    connections() {
      return db.connection.findMany({ where: { tenantId: scoped }, orderBy: { provider: "asc" } });
    },

    upsertConnection(
      provider: string,
      create: Omit<Prisma.ConnectionUncheckedCreateInput, "tenantId" | "provider">,
      update: Prisma.ConnectionUpdateInput,
    ) {
      return db.connection.upsert({
        where: { tenantId_provider: { tenantId: scoped, provider } },
        create: { ...create, tenantId: scoped, provider },
        update,
      });
    },

    profiles() {
      return db.customerPaymentProfile.findMany({
        where: { tenantId: scoped },
        orderBy: { customerName: "asc" },
      });
    },

    updateProfile(id: string, data: Prisma.CustomerPaymentProfileUpdateInput) {
      return db.customerPaymentProfile.updateMany({ where: { id, tenantId: scoped }, data });
    },

    upsertProfile(
      externalCustomerId: string,
      create: Omit<Prisma.CustomerPaymentProfileUncheckedCreateInput, "tenantId" | "externalCustomerId">,
      update: Prisma.CustomerPaymentProfileUpdateInput,
    ) {
      return db.customerPaymentProfile.upsert({
        where: { tenantId_externalCustomerId: { tenantId: scoped, externalCustomerId } },
        create: { ...create, tenantId: scoped, externalCustomerId },
        update,
      });
    },

    invoices() {
      return db.invoice.findMany({
        where: { tenantId: scoped },
        include: { customer: true },
        orderBy: { issueDate: "asc" },
      });
    },

    createInvoice(data: Omit<Prisma.InvoiceUncheckedCreateInput, "tenantId">) {
      return db.invoice.create({ data: { ...data, tenantId: scoped } });
    },

    updateInvoice(id: string, data: Prisma.InvoiceUpdateManyMutationInput) {
      return db.invoice.updateMany({ where: { id, tenantId: scoped }, data });
    },

    upsertInvoice(
      externalInvoiceId: string,
      create: Omit<Prisma.InvoiceUncheckedCreateInput, "tenantId" | "externalInvoiceId">,
      update: Prisma.InvoiceUpdateInput,
    ) {
      return db.invoice.upsert({
        where: { tenantId_externalInvoiceId: { tenantId: scoped, externalInvoiceId } },
        create: { ...create, tenantId: scoped, externalInvoiceId },
        update,
      });
    },

    policy() {
      return db.reminderPolicy.findFirst({ where: { tenantId: scoped } });
    },

    upsertPolicy(create: Omit<Prisma.ReminderPolicyUncheckedCreateInput, "tenantId">, update: Prisma.ReminderPolicyUpdateInput) {
      return db.reminderPolicy.upsert({
        where: { tenantId: scoped },
        create: { ...create, tenantId: scoped },
        update,
      });
    },

    drafts() {
      return db.draftQueue.findMany({
        where: { tenantId: scoped },
        include: { invoice: { include: { customer: true } } },
        orderBy: { createdAt: "desc" },
      });
    },

    draft(id: string) {
      return db.draftQueue.findFirst({
        where: { id, tenantId: scoped },
        include: { invoice: { include: { customer: true } } },
      });
    },

    invoice(id: string) {
      return db.invoice.findFirst({
        where: { id, tenantId: scoped },
        include: { customer: true },
      });
    },

    draftsForInvoiceStage(invoiceId: string, stage: number) {
      return db.draftQueue.findMany({ where: { tenantId: scoped, invoiceId, stage } });
    },

    createDraft(data: Omit<Prisma.DraftQueueUncheckedCreateInput, "tenantId">) {
      return db.draftQueue.create({ data: { ...data, tenantId: scoped } });
    },

    updateDraft(id: string, data: Prisma.DraftQueueUpdateManyMutationInput) {
      return db.draftQueue.updateMany({ where: { id, tenantId: scoped }, data });
    },

    updateDrafts(where: Prisma.DraftQueueWhereInput, data: Prisma.DraftQueueUpdateManyMutationInput) {
      return db.draftQueue.updateMany({ where: { ...where, tenantId: scoped }, data });
    },

    replies() {
      return db.replyEvent.findMany({ where: { tenantId: scoped }, orderBy: { createdAt: "desc" } });
    },

    createReply(data: Omit<Prisma.ReplyEventUncheckedCreateInput, "tenantId">) {
      return db.replyEvent.create({ data: { ...data, tenantId: scoped } });
    },

    audits(take = 200) {
      return db.auditLog.findMany({
        where: { tenantId: scoped },
        orderBy: { createdAt: "desc" },
        take,
      });
    },

    writeAudit(input: {
      actor: string;
      eventType: string;
      entityType: string;
      entityId: string;
      payload: unknown;
    }) {
      return db.auditLog.create({
        data: {
          tenantId: scoped,
          actor: input.actor,
          eventType: input.eventType,
          entityType: input.entityType,
          entityId: input.entityId,
          payloadJson: JSON.stringify(input.payload ?? {}),
        },
      });
    },

    createRegression(data: Omit<Prisma.RegressionCaseUncheckedCreateInput, "tenantId">) {
      return db.regressionCase.create({ data: { ...data, tenantId: scoped } });
    },
  };
}

export type TenantStore = ReturnType<typeof createTenantStore>;
