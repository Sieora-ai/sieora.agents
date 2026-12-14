import { diffCalendarDays } from "@/lib/engines/business-days";
import { ALLOWED_ACTIONS, FORBIDDEN_ACTIONS, type AllowedAction } from "@/lib/types";

export const GUARDRAIL_ORDER = [
  "kill_switch",
  "invoice_state",
  "usual_pay_date",
  "vip_exclusion",
  "frequency_cap",
  "capability_boundary",
] as const;

export type GuardrailCheckId = (typeof GUARDRAIL_ORDER)[number];
export type GuardrailOutcome = "allow" | "block" | "manual_review";

export type GuardrailCheck = {
  id: GuardrailCheckId;
  status: "passed" | "failed" | "skipped";
  detail: string;
};

export type GuardrailResult = {
  outcome: GuardrailOutcome;
  failedCheck: GuardrailCheckId | null;
  checks: GuardrailCheck[];
};

export type InvoiceGate = {
  status: string;
  balanceDue: number;
  pauseUntil: string | null;
  effectiveTriggerDate: string | null;
  lastRemindedAt: string | null;
};

const FORBIDDEN = new Set<string>(FORBIDDEN_ACTIONS);

export function assertAllowedAction(action: string): asserts action is AllowedAction {
  if (FORBIDDEN.has(action)) {
    throw new Error(`${action} is outside Sieora's capability boundary`);
  }
  if (!(ALLOWED_ACTIONS as readonly string[]).includes(action)) {
    throw new Error(`Unknown action: ${action}`);
  }
}

function skippedAfter(failedIndex: number): GuardrailCheck[] {
  return GUARDRAIL_ORDER.slice(failedIndex + 1).map((id) => ({
    id,
    status: "skipped",
    detail: "Not evaluated. An earlier guardrail already decided this invoice.",
  }));
}

function finish(
  checks: GuardrailCheck[],
  failed: GuardrailCheck | null,
  outcome: GuardrailOutcome,
): GuardrailResult {
  const failedIndex = failed ? GUARDRAIL_ORDER.indexOf(failed.id) : -1;
  const rest = failed ? skippedAfter(failedIndex) : [];
  return {
    outcome,
    failedCheck: failed?.id ?? null,
    checks: [...checks, ...rest],
  };
}

/**
 * Evaluate one invoice in the required order. The first failing check decides.
 * VIP is a manual-review route, not an auto-queue. Later checks are skipped
 * once a decision is made, which keeps the order observable in tests and audits.
 */
export function evaluateGuardrails(input: {
  today: string;
  killSwitchEnabled: boolean;
  invoice: InvoiceGate;
  customer: { isVip: boolean; overrideTriggerRule?: string | null };
  policy: { minDaysBetweenInvoiceEmails: number; maxEmailsPerCustomerPerDay: number };
  emailsToCustomerToday: number;
  requestedAction?: string;
}): GuardrailResult {
  const checks: GuardrailCheck[] = [];

  if (input.killSwitchEnabled) {
    const failed: GuardrailCheck = {
      id: "kill_switch",
      status: "failed",
      detail: "Tenant kill switch is on. No reminder can be queued or sent.",
    };
    return finish([failed], failed, "block");
  }
  checks.push({
    id: "kill_switch",
    status: "passed",
    detail: "Kill switch is off.",
  });

  const state = invoiceStateCheck(input.invoice, input.today);
  checks.push(state);
  if (state.status === "failed") return finish(checks, state, "block");

  const usual = usualPayDateCheck(input.invoice, input.today);
  checks.push(usual);
  if (usual.status === "failed") return finish(checks, usual, "block");

  if (input.customer.isVip) {
    const failed: GuardrailCheck = {
      id: "vip_exclusion",
      status: "failed",
      detail: "VIP customers stay on manual review and are never auto-queued or auto-sent.",
    };
    return finish(checks, failed, "manual_review");
  }
  checks.push({
    id: "vip_exclusion",
    status: "passed",
    detail: "Customer is not marked VIP.",
  });

  const frequency = frequencyCheck(input);
  checks.push(frequency);
  if (frequency.status === "failed") return finish(checks, frequency, "block");

  const capability = capabilityCheck(input.requestedAction ?? "draft_reminder");
  checks.push(capability);
  if (capability.status === "failed") return finish(checks, capability, "block");

  return finish(checks, null, "allow");
}

function invoiceStateCheck(invoice: InvoiceGate, today: string): GuardrailCheck {
  if (invoice.status !== "open") {
    return {
      id: "invoice_state",
      status: "failed",
      detail: `Invoice status is ${invoice.status}. Only open invoices can be reminded.`,
    };
  }
  if (!(invoice.balanceDue > 0)) {
    return {
      id: "invoice_state",
      status: "failed",
      detail: "Balance due is zero.",
    };
  }
  if (invoice.pauseUntil && today <= invoice.pauseUntil) {
    return {
      id: "invoice_state",
      status: "failed",
      detail: `Paused until ${invoice.pauseUntil}.`,
    };
  }
  return {
    id: "invoice_state",
    status: "passed",
    detail: "Open, balance due is above zero, and no pause is in force.",
  };
}

function usualPayDateCheck(invoice: InvoiceGate, today: string): GuardrailCheck {
  if (!invoice.effectiveTriggerDate) {
    return {
      id: "usual_pay_date",
      status: "failed",
      detail: "Effective trigger date has not been calculated.",
    };
  }
  if (today > invoice.effectiveTriggerDate) {
    return {
      id: "usual_pay_date",
      status: "passed",
      detail: `Today is after the effective trigger date ${invoice.effectiveTriggerDate}.`,
    };
  }
  return {
    id: "usual_pay_date",
    status: "failed",
    detail: `Today is not after the effective trigger date ${invoice.effectiveTriggerDate}. Reminders wait until the customer is past their usual pay date.`,
  };
}

function frequencyCheck(input: {
  today: string;
  invoice: InvoiceGate;
  policy: { minDaysBetweenInvoiceEmails: number; maxEmailsPerCustomerPerDay: number };
  emailsToCustomerToday: number;
}): GuardrailCheck {
  const { lastRemindedAt } = input.invoice;
  if (lastRemindedAt) {
    const gap = diffCalendarDays(input.today, lastRemindedAt);
    if (gap < input.policy.minDaysBetweenInvoiceEmails) {
      return {
        id: "frequency_cap",
        status: "failed",
        detail: `Last reminder on this invoice was ${gap} day(s) ago. Minimum gap is ${input.policy.minDaysBetweenInvoiceEmails}.`,
      };
    }
  }
  if (input.emailsToCustomerToday >= input.policy.maxEmailsPerCustomerPerDay) {
    return {
      id: "frequency_cap",
      status: "failed",
      detail: `This customer already has ${input.emailsToCustomerToday} reminder email(s) today. Cap is ${input.policy.maxEmailsPerCustomerPerDay}.`,
    };
  }
  return {
    id: "frequency_cap",
    status: "passed",
    detail: "Invoice gap and per-customer daily cap both pass.",
  };
}

function capabilityCheck(action: string): GuardrailCheck {
  if (FORBIDDEN.has(action)) {
    return {
      id: "capability_boundary",
      status: "failed",
      detail: `${action} is not a Sieora action. Write-offs, credit notes, and bank payments are out of scope.`,
    };
  }
  if (!(ALLOWED_ACTIONS as readonly string[]).includes(action)) {
    return {
      id: "capability_boundary",
      status: "failed",
      detail: `Unknown action ${action}.`,
    };
  }
  return {
    id: "capability_boundary",
    status: "passed",
    detail: "Draft-only path. No write-off, credit note, or bank payment exists here.",
  };
}
