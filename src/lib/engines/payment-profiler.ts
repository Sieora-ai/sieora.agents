import {
  addBusinessDays,
  addCalendarDays,
  addCalendarMonths,
  dayOfMonth,
  diffCalendarDays,
  maxDate,
  type HolidaySet,
} from "@/lib/engines/business-days";
import { HIGH_CONFIDENCE_MIN_PAID, type Confidence, isTriggerOverride } from "@/lib/types";

export type HistoricalPayment = {
  issueDate: string;
  paidDate: string;
};

export type PaymentProfile = {
  paidInvoiceCount: number;
  medianDaysToPay: number | null;
  slowestDaysToPay: number | null;
  typicalDayOfMonth: number | null;
  confidence: Confidence;
};

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

/**
 * Learn a customer's pay pattern from paid invoices in the trailing 12 months.
 * Confidence is high only when at least three paid invoices fall in the window.
 */
export function profilePayments(payments: HistoricalPayment[], asOf: string): PaymentProfile {
  const windowStart = addCalendarMonths(asOf, -12);
  const sample = payments.filter((payment) => payment.paidDate >= windowStart && payment.paidDate <= asOf);
  const daysToPay = sample
    .map((payment) => diffCalendarDays(payment.paidDate, payment.issueDate))
    .filter((days) => days >= 0);
  const payDays = sample.map((payment) => dayOfMonth(payment.paidDate));
  const medianDays = median(daysToPay);
  const typical = median(payDays);

  return {
    paidInvoiceCount: sample.length,
    medianDaysToPay: medianDays,
    slowestDaysToPay: daysToPay.length > 0 ? Math.max(...daysToPay) : null,
    typicalDayOfMonth: typical == null ? null : Math.round(typical),
    confidence: sample.length >= HIGH_CONFIDENCE_MIN_PAID ? "high" : "low",
  };
}

export type TriggerBasis = "pre_due_override" | "due_date" | "usual_pay_plus_grace";

export type EffectiveTrigger = {
  date: string;
  basis: TriggerBasis;
  usualPayDate: string | null;
};

/**
 * effective_trigger_date = max(due_date, issue_date + median_days_to_pay + grace business days)
 * when confidence is high. Low confidence falls back to due_date unless the
 * customer override explicitly allows an earlier trigger.
 * The result is never earlier than the customer's usual pay date unless overridden.
 */
export function effectiveTriggerDate(input: {
  issueDate: string;
  dueDate: string;
  medianDaysToPay: number | null;
  confidence: Confidence;
  graceBufferBusinessDays: number;
  overrideTriggerRule?: string | null;
  holidays?: HolidaySet;
}): EffectiveTrigger {
  const holidays = input.holidays ?? new Set<string>();
  const override = isTriggerOverride(input.overrideTriggerRule) ? input.overrideTriggerRule : null;
  const usualPayDate =
    input.medianDaysToPay == null
      ? null
      : addCalendarDays(input.issueDate, Math.round(input.medianDaysToPay));

  if (override === "allow_pre_due") {
    return { date: input.issueDate, basis: "pre_due_override", usualPayDate };
  }

  const useDueDate = override === "use_due_date" || input.confidence === "low" || usualPayDate == null;
  if (useDueDate) {
    return { date: input.dueDate, basis: "due_date", usualPayDate };
  }

  const withGrace = addBusinessDays(usualPayDate, input.graceBufferBusinessDays, holidays);
  return {
    date: maxDate(input.dueDate, withGrace),
    basis: "usual_pay_plus_grace",
    usualPayDate,
  };
}
