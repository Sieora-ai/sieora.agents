import { parseStages } from "@/lib/engines/cadence";
import {
  DEFAULT_GRACE_BUFFER_BUSINESS_DAYS,
  DEFAULT_MAX_EMAILS_PER_CUSTOMER_PER_DAY,
  DEFAULT_MIN_DAYS_BETWEEN_EMAILS,
  DEFAULT_STAGES,
  type StageDefinition,
} from "@/lib/types";

export type PolicyShape = {
  graceBufferBusinessDays: number;
  minDaysBetweenInvoiceEmails: number;
  maxEmailsPerCustomerPerDay: number;
  stages: StageDefinition[];
  templates: Record<string, { subject?: string; body?: string }>;
};

type PolicyRow = {
  graceBufferBusinessDays: number;
  minDaysBetweenInvoiceEmails: number;
  maxEmailsPerCustomerPerDay: number;
  stagesJson: string;
  defaultTemplatesJson: string;
};

export function readPolicy(row: PolicyRow | null): PolicyShape {
  return {
    graceBufferBusinessDays: row?.graceBufferBusinessDays ?? DEFAULT_GRACE_BUFFER_BUSINESS_DAYS,
    minDaysBetweenInvoiceEmails: row?.minDaysBetweenInvoiceEmails ?? DEFAULT_MIN_DAYS_BETWEEN_EMAILS,
    maxEmailsPerCustomerPerDay: row?.maxEmailsPerCustomerPerDay ?? DEFAULT_MAX_EMAILS_PER_CUSTOMER_PER_DAY,
    stages: parseStages(safeJson(row?.stagesJson)),
    templates: readTemplates(safeJson(row?.defaultTemplatesJson)),
  };
}

export function policyCreateData(policy: PolicyShape = defaultPolicy()) {
  return {
    graceBufferBusinessDays: policy.graceBufferBusinessDays,
    minDaysBetweenInvoiceEmails: policy.minDaysBetweenInvoiceEmails,
    maxEmailsPerCustomerPerDay: policy.maxEmailsPerCustomerPerDay,
    stagesJson: JSON.stringify(policy.stages),
    defaultTemplatesJson: JSON.stringify(policy.templates),
  };
}

export function defaultPolicy(): PolicyShape {
  return {
    graceBufferBusinessDays: DEFAULT_GRACE_BUFFER_BUSINESS_DAYS,
    minDaysBetweenInvoiceEmails: DEFAULT_MIN_DAYS_BETWEEN_EMAILS,
    maxEmailsPerCustomerPerDay: DEFAULT_MAX_EMAILS_PER_CUSTOMER_PER_DAY,
    stages: DEFAULT_STAGES,
    templates: {},
  };
}

function safeJson(value: string | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function readTemplates(value: unknown): PolicyShape["templates"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as PolicyShape["templates"];
}
