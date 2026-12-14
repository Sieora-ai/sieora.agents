import type { ReplyClassification } from "@/lib/types";

export type PaymentSpec = { issueOffset: number; dayToPay: number };

export type CustomerSpec = {
  externalCustomerId: string;
  customerName: string;
  contactEmail: string;
  isVip?: boolean;
  payments: PaymentSpec[];
};

export type OpenInvoiceSpec = {
  externalInvoiceId: string;
  invoiceNumber: string;
  externalCustomerId: string;
  totalAmount: number;
  balanceDue: number;
  issueOffset: number;
  dueOffset: number;
  reminderStage?: number;
  lastRemindedOffset?: number;
};

export type ScriptedReply = {
  invoiceNumber: string;
  classification: ReplyClassification;
  snippet: string;
  promisedOffset?: number;
  returnOffset?: number;
};

export type TenantBook = {
  slug: string;
  name: string;
  currency: string;
  accountingProvider: "quickbooks" | "xero" | "sage";
  emailProvider: "gmail" | "microsoft365";
  accountingAccountName: string;
  emailAccountName: string;
  graceBufferBusinessDays: number;
  minDaysBetweenInvoiceEmails: number;
  maxEmailsPerCustomerPerDay: number;
  customers: CustomerSpec[];
  openInvoices: OpenInvoiceSpec[];
  scriptedReplies: ScriptedReply[];
};

function history(days: number[]): PaymentSpec[] {
  return days.map((dayToPay, index) => {
    const paidOffset = -28 - index * 26;
    return { issueOffset: paidOffset - dayToPay, dayToPay };
  });
}

export const GOFLOW_BOOK: TenantBook = {
  slug: "goflow-bpo",
  name: "GoFlow BPO",
  currency: "ZAR",
  accountingProvider: "quickbooks",
  emailProvider: "gmail",
  accountingAccountName: "GoFlow BPO Sandbox",
  emailAccountName: "collections@goflowbpo.example",
  graceBufferBusinessDays: 2,
  minDaysBetweenInvoiceEmails: 7,
  maxEmailsPerCustomerPerDay: 1,
  customers: [
    {
      externalCustomerId: "cust-mara",
      customerName: "Mara Textile Co.",
      contactEmail: "ap@maratextile.example",
      payments: history([14, 15, 16, 16, 18, 20]),
    },
    {
      externalCustomerId: "cust-kestrel",
      customerName: "Kestrel Freight",
      contactEmail: "finance@kestrel-freight.example",
      payments: history([20, 21, 22, 22, 24, 26]),
    },
    {
      externalCustomerId: "cust-veld",
      customerName: "Veld & Pine Catering",
      contactEmail: "accounts@veldandpine.example",
      isVip: true,
      payments: history([12, 14, 14, 15, 18]),
    },
    {
      externalCustomerId: "cust-sable",
      customerName: "Sable Studio",
      contactEmail: "hello@sablestudio.example",
      payments: history([11]),
    },
    {
      externalCustomerId: "cust-northline",
      customerName: "Northline Components",
      contactEmail: "ap@northline.example",
      payments: history([26, 27, 28, 28, 30, 33]),
    },
    {
      externalCustomerId: "cust-harrow",
      customerName: "Harrow Office",
      contactEmail: "billing@harrow-office.example",
      payments: history([8, 9, 10, 10, 12, 14]),
    },
    {
      externalCustomerId: "cust-amber",
      customerName: "Amber Health",
      contactEmail: "accounts@amberhealth.example",
      payments: history([14, 15, 16, 17, 19]),
    },
    {
      externalCustomerId: "cust-plover",
      customerName: "Plover Digital",
      contactEmail: "finance@plover-digital.example",
      payments: history([12, 13, 15, 16, 18]),
    },
  ],
  openInvoices: [
    invoice("INV-1042", "cust-mara", 24800, -26),
    invoice("INV-1048", "cust-kestrel", 11250, -9),
    invoice("INV-1033", "cust-veld", 8640, -40),
    invoice("INV-1051", "cust-sable", 6400, -12),
    invoice("INV-1055", "cust-northline", 31200, -20),
    invoice("INV-1060", "cust-harrow", 15750, -40, { reminderStage: 1, lastRemindedOffset: -10 }),
    invoice("INV-1020", "cust-amber", 5400, -30),
    invoice("INV-1066", "cust-plover", 9800, -22),
  ],
  scriptedReplies: [
    {
      invoiceNumber: "INV-1020",
      classification: "dispute",
      snippet: "We dispute this invoice. The hours on the timesheet do not match the purchase order.",
    },
    {
      invoiceNumber: "INV-1066",
      classification: "promise_to_pay",
      snippet: "We will pay on the date we confirmed with your accounts team.",
      promisedOffset: 3,
    },
  ],
};

export const PRACTICE_BOOK: TenantBook = {
  slug: "sample-practice",
  name: "Sample Accounting Practice",
  currency: "ZAR",
  accountingProvider: "xero",
  emailProvider: "microsoft365",
  accountingAccountName: "Sample Practice Sandbox",
  emailAccountName: "books@samplepractice.example",
  graceBufferBusinessDays: 3,
  minDaysBetweenInvoiceEmails: 7,
  maxEmailsPerCustomerPerDay: 1,
  customers: [
    {
      externalCustomerId: "cust-finch",
      customerName: "Blue Finch Books",
      contactEmail: "accounts@bluefinch.example",
      payments: history([10, 11, 12, 12, 14, 15]),
    },
    {
      externalCustomerId: "cust-orchard",
      customerName: "Orchard Dental",
      contactEmail: "billing@orchard-dental.example",
      payments: history([28, 29, 30, 30, 32, 36]),
    },
    {
      externalCustomerId: "cust-cobalt",
      customerName: "Cobalt Legal",
      contactEmail: "finance@cobalt-legal.example",
      payments: [
        { issueOffset: -80, dayToPay: 9 },
        { issueOffset: -140, dayToPay: 40 },
      ],
    },
  ],
  openInvoices: [
    invoice("ACP-2001", "cust-finch", 3750, -25),
    invoice("ACP-2008", "cust-orchard", 14200, -8),
    invoice("ACP-2014", "cust-cobalt", 8900, -4),
  ],
  scriptedReplies: [],
};

export const TENANT_BOOKS = [GOFLOW_BOOK, PRACTICE_BOOK];

export function bookBySlug(slug: string): TenantBook | undefined {
  return TENANT_BOOKS.find((book) => book.slug === slug);
}

function invoice(
  invoiceNumber: string,
  externalCustomerId: string,
  amount: number,
  issueOffset: number,
  workflow?: { reminderStage?: number; lastRemindedOffset?: number },
): OpenInvoiceSpec {
  return {
    externalInvoiceId: invoiceNumber.toLowerCase(),
    invoiceNumber,
    externalCustomerId,
    totalAmount: amount,
    balanceDue: amount,
    issueOffset,
    dueOffset: issueOffset,
    reminderStage: workflow?.reminderStage,
    lastRemindedOffset: workflow?.lastRemindedOffset,
  };
}
