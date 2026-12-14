import type { AccountingConnector, ExternalInvoice } from "@/lib/connectors/types";

export type QboInvoice = {
  Id?: string;
  DocNumber?: string;
  TotalAmt?: number;
  Balance?: number;
  TxnDate?: string;
  DueDate?: string;
  CurrencyRef?: { value?: string };
  CustomerRef?: { value?: string; name?: string };
};

export function mapQuickbooksInvoice(raw: QboInvoice): ExternalInvoice | null {
  if (!raw.Id || !raw.CustomerRef?.value || !raw.TxnDate) return null;
  const balance = Number(raw.Balance ?? 0);
  const total = Number(raw.TotalAmt ?? balance);
  const paid = balance <= 0;
  return {
    externalInvoiceId: raw.Id,
    invoiceNumber: raw.DocNumber || `QBO-${raw.Id}`,
    externalCustomerId: raw.CustomerRef.value,
    currency: raw.CurrencyRef?.value || "USD",
    totalAmount: total,
    balanceDue: balance,
    issueDate: raw.TxnDate,
    dueDate: raw.DueDate || raw.TxnDate,
    status: paid ? "paid" : "open",
    paidAt: paid ? raw.TxnDate : null,
  };
}

export function createQuickbooksConnector(input: {
  accessToken: string;
  realmId: string;
  environment?: string;
}): AccountingConnector {
  const host =
    input.environment === "production"
      ? "https://quickbooks.api.intuit.com"
      : "https://sandbox-quickbooks.api.intuit.com";
  return {
    provider: "quickbooks",
    mode: "live",
    async listCustomers() {
      const rows = await query<{ Customer?: Array<{ Id: string; DisplayName?: string; PrimaryEmailAddr?: { Address?: string } }> }>(
        host,
        input,
        "select * from Customer maxresults 200",
      );
      return (rows.Customer ?? []).map((customer) => ({
        externalCustomerId: customer.Id,
        customerName: customer.DisplayName || customer.Id,
        contactEmail: customer.PrimaryEmailAddr?.Address || "",
      }));
    },
    async listInvoices() {
      const rows = await query<{ Invoice?: QboInvoice[] }>(host, input, "select * from Invoice maxresults 200");
      return (rows.Invoice ?? []).map(mapQuickbooksInvoice).filter((invoice): invoice is ExternalInvoice => invoice != null);
    },
  };
}

async function query<T>(host: string, input: { accessToken: string; realmId: string }, statement: string): Promise<T> {
  const url = new URL(`${host}/v3/company/${input.realmId}/query`);
  url.searchParams.set("query", statement);
  const response = await fetch(url, {
    headers: {
      authorization: `Bearer ${input.accessToken}`,
      accept: "application/json",
    },
  });
  if (!response.ok) throw new Error(`QuickBooks query failed (${response.status})`);
  const payload = (await response.json()) as { QueryResponse?: T };
  return (payload.QueryResponse ?? {}) as T;
}
