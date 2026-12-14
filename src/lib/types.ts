export const PROVIDERS = ["quickbooks", "xero", "sage", "gmail", "microsoft365"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const ACCESS_SCOPES = ["read_only", "draft_and_send"] as const;
export type AccessScope = (typeof ACCESS_SCOPES)[number];

export const INVOICE_STATUSES = ["open", "paid", "disputed", "paused", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const APPROVAL_STATUSES = [
  "pending",
  "approved",
  "edited_and_approved",
  "skipped",
  "sent",
  "blocked",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const REPLY_CLASSIFICATIONS = [
  "proof_of_payment",
  "dispute",
  "promise_to_pay",
  "out_of_office",
  "unknown",
] as const;
export type ReplyClassification = (typeof REPLY_CLASSIFICATIONS)[number];

export type Confidence = "high" | "low";
export type SupervisorStatus = "passed" | "flagged";
export type TriggerOverride = "use_due_date" | "allow_pre_due";

export type StageDefinition = {
  stage: number;
  daysAfterTrigger: number;
  label: string;
};

export const DEFAULT_STAGES: StageDefinition[] = [
  { stage: 1, daysAfterTrigger: 3, label: "Friendly nudge" },
  { stage: 2, daysAfterTrigger: 14, label: "Follow-up" },
  { stage: 3, daysAfterTrigger: 30, label: "Final reminder" },
];

export const DEFAULT_GRACE_BUFFER_BUSINESS_DAYS = 2;
export const DEFAULT_MIN_DAYS_BETWEEN_EMAILS = 7;
export const DEFAULT_MAX_EMAILS_PER_CUSTOMER_PER_DAY = 1;
export const DEFAULT_AUTONOMY_THRESHOLD_PCT = 95;
export const HIGH_CONFIDENCE_MIN_PAID = 3;
export const AUTONOMY_MIN_SAMPLE = 10;

export const FORBIDDEN_ACTIONS = ["write_off", "credit_note", "bank_payment"] as const;
export const ALLOWED_ACTIONS = [
  "draft_reminder",
  "record_reply",
  "pause_invoice",
  "skip_draft",
] as const;
export type AllowedAction = (typeof ALLOWED_ACTIONS)[number];

export function isTriggerOverride(value: string | null | undefined): value is TriggerOverride {
  return value === "use_due_date" || value === "allow_pre_due";
}
