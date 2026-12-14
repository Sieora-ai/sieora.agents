import { summarizeAr, type ArSummary } from "@/lib/engines/ar-summary";
import { addCalendarDays, type HolidaySet } from "@/lib/engines/business-days";
import { nextDueStage } from "@/lib/engines/cadence";
import { southAfricanHolidays } from "@/lib/engines/holidays";
import { planQueue, type QueuePlan } from "@/lib/engines/plan-queue";
import { effectiveTriggerDate, profilePayments, type PaymentProfile } from "@/lib/engines/payment-profiler";
import { triageReply, type TriageResult } from "@/lib/engines/reply-triage";
import { DEFAULT_STAGES, type Confidence } from "@/lib/types";
import type { OpenInvoiceSpec, TenantBook } from "@/lib/demo/books";

export type ForecastRow = {
  invoiceNumber: string;
  externalInvoiceId: string;
  customerId: string;
  customerName: string;
  amount: number;
  confidence: Confidence;
  medianDaysToPay: number | null;
  isVip: boolean;
  status: string;
  effectiveTriggerDate: string | null;
  action: QueuePlan["action"];
  stage: number | null;
  reason: string;
};

export type TenantForecast = {
  rows: ForecastRow[];
  summary: ArSummary;
  profiles: Array<PaymentProfile & { externalCustomerId: string; customerName: string; isVip: boolean }>;
};

export function forecastTenant(
  book: TenantBook,
  today: string,
  holidays: HolidaySet = southAfricanHolidays,
): TenantForecast {
  const profiles = new Map<string, PaymentProfile & { customerName: string; isVip: boolean; email: string }>();
  for (const customer of book.customers) {
    const payments = customer.payments.map((payment) => {
      const issueDate = addCalendarDays(today, payment.issueOffset);
      return { issueDate, paidDate: addCalendarDays(issueDate, payment.dayToPay) };
    });
    profiles.set(customer.externalCustomerId, {
      ...profilePayments(payments, today),
      customerName: customer.customerName,
      isVip: Boolean(customer.isVip),
      email: customer.contactEmail,
    });
  }

  const patches = new Map<string, TriageResult>();
  for (const reply of book.scriptedReplies) {
    patches.set(
      reply.invoiceNumber,
      triageReply({
        classification: reply.classification,
        today,
        promisedDate: reply.promisedOffset == null ? null : addCalendarDays(today, reply.promisedOffset),
        returnDate: reply.returnOffset == null ? null : addCalendarDays(today, reply.returnOffset),
        holidays,
      }),
    );
  }

  const prepared = book.openInvoices.map((invoice) => {
    const profile = profiles.get(invoice.externalCustomerId);
    if (!profile) throw new Error(`Missing customer ${invoice.externalCustomerId}`);
    const issueDate = addCalendarDays(today, invoice.issueOffset);
    const dueDate = addCalendarDays(today, invoice.dueOffset);
    const trigger = effectiveTriggerDate({
      issueDate,
      dueDate,
      medianDaysToPay: profile.medianDaysToPay,
      confidence: profile.confidence,
      graceBufferBusinessDays: book.graceBufferBusinessDays,
      overrideTriggerRule: null,
      holidays,
    });
    const patch = patches.get(invoice.invoiceNumber);
    const status = patch?.invoicePatch.status ?? "open";
    const pauseUntil = patch?.invoicePatch.pauseUntil === undefined ? null : patch.invoicePatch.pauseUntil;
    return { invoice, profile, issueDate, dueDate, triggerDate: trigger.date, status, pauseUntil };
  });

  const plans = planQueue(
    prepared.map((row) => ({
      id: row.invoice.invoiceNumber,
      customerId: row.invoice.externalCustomerId,
      stage:
        row.triggerDate == null
          ? null
          : nextDueStage({
              today,
              effectiveTriggerDate: row.triggerDate,
              reminderStage: row.invoice.reminderStage ?? 0,
              stages: DEFAULT_STAGES,
            }),
      today,
      killSwitchEnabled: false,
      invoice: {
        status: row.status,
        balanceDue: row.invoice.balanceDue,
        pauseUntil: row.pauseUntil,
        effectiveTriggerDate: row.triggerDate,
        lastRemindedAt:
          row.invoice.lastRemindedOffset == null ? null : addCalendarDays(today, row.invoice.lastRemindedOffset),
      },
      customer: { isVip: row.profile.isVip, overrideTriggerRule: null },
      policy: {
        minDaysBetweenInvoiceEmails: book.minDaysBetweenInvoiceEmails,
        maxEmailsPerCustomerPerDay: book.maxEmailsPerCustomerPerDay,
      },
    })),
  );
  const planById = new Map(plans.map((plan) => [plan.id, plan]));

  const rows: ForecastRow[] = prepared.map((row) => {
    const plan = planById.get(row.invoice.invoiceNumber);
    return {
      invoiceNumber: row.invoice.invoiceNumber,
      externalInvoiceId: row.invoice.externalInvoiceId,
      customerId: row.invoice.externalCustomerId,
      customerName: row.profile.customerName,
      amount: row.invoice.balanceDue,
      confidence: row.profile.confidence,
      medianDaysToPay: row.profile.medianDaysToPay,
      isVip: row.profile.isVip,
      status: row.status,
      effectiveTriggerDate: row.triggerDate,
      action: plan?.action ?? "skip",
      stage: plan?.stage ?? null,
      reason: plan?.reason ?? "",
    };
  });

  return {
    rows,
    summary: summarizeAr(
      rows.map((row) => ({
        status: row.status,
        balanceDue: row.amount,
        isVip: row.isVip,
        effectiveTriggerDate: row.effectiveTriggerDate,
      })),
      today,
    ),
    profiles: [...profiles.entries()].map(([externalCustomerId, profile]) => ({
      externalCustomerId,
      customerName: profile.customerName,
      isVip: profile.isVip,
      paidInvoiceCount: profile.paidInvoiceCount,
      medianDaysToPay: profile.medianDaysToPay,
      slowestDaysToPay: profile.slowestDaysToPay,
      typicalDayOfMonth: profile.typicalDayOfMonth,
      confidence: profile.confidence,
    })),
  };
}

export function paidInvoiceRecords(book: TenantBook, today: string) {
  return book.customers.flatMap((customer) =>
    customer.payments.map((payment, index) => {
      const issueDate = addCalendarDays(today, payment.issueOffset);
      const paidDate = addCalendarDays(issueDate, payment.dayToPay);
      return {
        externalInvoiceId: `paid-${customer.externalCustomerId}-${index + 1}`,
        invoiceNumber: `HIST-${customer.externalCustomerId.slice(5).toUpperCase()}-${index + 1}`,
        externalCustomerId: customer.externalCustomerId,
        currency: book.currency,
        totalAmount: 1800 + index * 250,
        balanceDue: 0,
        issueDate,
        dueDate: issueDate,
        status: "paid" as const,
        paidAt: paidDate,
      };
    }),
  );
}

export function openInvoiceRecords(book: TenantBook, today: string) {
  return book.openInvoices.map((invoice: OpenInvoiceSpec) => ({
    externalInvoiceId: invoice.externalInvoiceId,
    invoiceNumber: invoice.invoiceNumber,
    externalCustomerId: invoice.externalCustomerId,
    currency: book.currency,
    totalAmount: invoice.totalAmount,
    balanceDue: invoice.balanceDue,
    issueDate: addCalendarDays(today, invoice.issueOffset),
    dueDate: addCalendarDays(today, invoice.dueOffset),
    status: "open" as const,
    paidAt: null,
    reminderStage: invoice.reminderStage ?? 0,
    lastRemindedAt:
      invoice.lastRemindedOffset == null ? null : addCalendarDays(today, invoice.lastRemindedOffset),
  }));
}
