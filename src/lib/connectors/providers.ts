import type { AccessScope, Provider } from "@/lib/types";

export type ProviderKind = "accounting" | "email";

export type ProviderInfo = {
  id: Provider;
  label: string;
  kind: ProviderKind;
  description: string;
  defaultScope: AccessScope;
};

export const PROVIDER_INFO: ProviderInfo[] = [
  {
    id: "quickbooks",
    label: "QuickBooks Online",
    kind: "accounting",
    description: "Read open and paid invoices. Sieora does not write back to the ledger.",
    defaultScope: "read_only",
  },
  {
    id: "xero",
    label: "Xero",
    kind: "accounting",
    description: "Read invoices and contacts from a Xero organisation.",
    defaultScope: "read_only",
  },
  {
    id: "sage",
    label: "Sage",
    kind: "accounting",
    description: "Read invoices from Sage Business Cloud Accounting.",
    defaultScope: "read_only",
  },
  {
    id: "gmail",
    label: "Gmail",
    kind: "email",
    description: "Read mail, or draft and send reminders after a person approves them.",
    defaultScope: "draft_and_send",
  },
  {
    id: "microsoft365",
    label: "Microsoft 365",
    kind: "email",
    description: "Read Outlook mail, or send an approved reminder from the practice mailbox.",
    defaultScope: "draft_and_send",
  },
];

export function providerInfo(id: string): ProviderInfo | undefined {
  return PROVIDER_INFO.find((provider) => provider.id === id);
}
