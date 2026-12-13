import type { TenantBook } from "@/lib/demo/books";
import { openInvoiceRecords, paidInvoiceRecords } from "@/lib/demo/forecast";
import type { AccountingConnector, ExternalCustomer, ExternalInvoice, MailSender } from "@/lib/connectors/types";
import { assertReadOnlyConnector } from "@/lib/connectors/types";
import type { AccessScope, Provider } from "@/lib/types";

export function createSandboxConnector(book: TenantBook, today: string): AccountingConnector {
  const customers: ExternalCustomer[] = book.customers.map((customer) => ({
    externalCustomerId: customer.externalCustomerId,
    customerName: customer.customerName,
    contactEmail: customer.contactEmail,
  }));
  const invoices: ExternalInvoice[] = [
    ...paidInvoiceRecords(book, today),
    ...openInvoiceRecords(book, today).map((invoice) => ({
      externalInvoiceId: invoice.externalInvoiceId,
      invoiceNumber: invoice.invoiceNumber,
      externalCustomerId: invoice.externalCustomerId,
      currency: invoice.currency,
      totalAmount: invoice.totalAmount,
      balanceDue: invoice.balanceDue,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      status: "open" as const,
      paidAt: null,
    })),
  ];
  const connector: AccountingConnector = {
    provider: book.accountingProvider,
    mode: "sandbox",
    async listCustomers() {
      return customers;
    },
    async listInvoices() {
      return invoices;
    },
  };
  assertReadOnlyConnector(connector);
  return connector;
}

export function createSandboxMailSender(provider: Provider, scope: AccessScope): MailSender {
  const canSend = scope === "draft_and_send";
  return {
    provider,
    scope,
    canSend,
    mode: canSend ? "sandbox" : "blocked",
    async send(message) {
      if (!canSend) {
        throw new Error("Email connection is read-only");
      }
      const digest = Buffer.from(`${message.to}|${message.subject}`).toString("base64url").slice(0, 12);
      return { mode: "sandbox", providerMessageId: `sandbox_${digest}` };
    },
  };
}
