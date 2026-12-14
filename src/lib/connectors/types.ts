import type { AccessScope, Provider } from "@/lib/types";

export type ExternalCustomer = {
  externalCustomerId: string;
  customerName: string;
  contactEmail: string;
};

export type ExternalInvoice = {
  externalInvoiceId: string;
  invoiceNumber: string;
  externalCustomerId: string;
  currency: string;
  totalAmount: number;
  balanceDue: number;
  issueDate: string;
  dueDate: string;
  status: "open" | "paid" | "void";
  paidAt: string | null;
};

/**
 * Accounting connectors are read-only on purpose. Sieora never creates
 * payments, credit notes, or write-offs in the ledger.
 */
export type AccountingConnector = {
  readonly provider: Provider;
  readonly mode: "sandbox" | "live";
  listCustomers(): Promise<ExternalCustomer[]>;
  listInvoices(): Promise<ExternalInvoice[]>;
};

const FORBIDDEN_CONNECTOR_METHODS = ["createPayment", "voidInvoice", "createCreditMemo", "writeOff"] as const;

export function assertReadOnlyConnector(connector: AccountingConnector): void {
  const record = connector as AccountingConnector & Record<string, unknown>;
  for (const method of FORBIDDEN_CONNECTOR_METHODS) {
    if (typeof record[method] === "function") {
      throw new Error(`Connector exposes forbidden method ${method}`);
    }
  }
}

export type OutboundMail = {
  to: string;
  subject: string;
  body: string;
};

export type MailSendResult = {
  mode: "sandbox" | "live";
  providerMessageId: string;
};

export type MailSender = {
  provider: Provider;
  scope: AccessScope;
  canSend: boolean;
  mode: "sandbox" | "live" | "blocked";
  send(message: OutboundMail): Promise<MailSendResult>;
};
