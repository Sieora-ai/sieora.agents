import { describe, expect, it } from "vitest";
import { effectiveTriggerDate } from "@/lib/engines/payment-profiler";
import {
  assertAllowedAction,
  evaluateGuardrails,
  GUARDRAIL_ORDER,
  type GuardrailResult,
} from "@/lib/engines/guardrails";
import { planQueue, type QueueItem } from "@/lib/engines/plan-queue";

const TODAY = "2026-12-13";

function input(overrides: Partial<Parameters<typeof evaluateGuardrails>[0]> = {}) {
  return {
    today: TODAY,
    killSwitchEnabled: false,
    invoice: {
      status: "open",
      balanceDue: 1000,
      pauseUntil: null,
      effectiveTriggerDate: "2026-12-01",
      lastRemindedAt: null,
    },
    customer: { isVip: false, overrideTriggerRule: null },
    policy: { minDaysBetweenInvoiceEmails: 7, maxEmailsPerCustomerPerDay: 1 },
    emailsToCustomerToday: 0,
    requestedAction: "draft_reminder",
    ...overrides,
  };
}

function failed(result: GuardrailResult) {
  return result.checks.find((check) => check.status === "failed");
}

describe("guardrail engine", () => {
  it("evaluates checks in the required order", () => {
    const result = evaluateGuardrails(input());
    expect(result.checks.map((check) => check.id)).toEqual([...GUARDRAIL_ORDER]);
    expect(result.outcome).toBe("allow");
    expect(result.failedCheck).toBeNull();
  });

  it("stops at the kill switch before any later check", () => {
    const result = evaluateGuardrails(
      input({
        killSwitchEnabled: true,
        invoice: {
          status: "disputed",
          balanceDue: 0,
          pauseUntil: null,
          effectiveTriggerDate: null,
          lastRemindedAt: TODAY,
        },
      }),
    );
    expect(result.outcome).toBe("block");
    expect(result.failedCheck).toBe("kill_switch");
    expect(result.checks[0]?.status).toBe("failed");
    expect(result.checks.slice(1).every((check) => check.status === "skipped")).toBe(true);
  });

  it("blocks invoices that are not open, have no balance, are disputed, or are paused", () => {
    expect(failed(evaluateGuardrails(input({ invoice: { ...input().invoice, status: "paid" } })))?.id).toBe(
      "invoice_state",
    );
    expect(failed(evaluateGuardrails(input({ invoice: { ...input().invoice, balanceDue: 0 } })))?.id).toBe(
      "invoice_state",
    );
    expect(failed(evaluateGuardrails(input({ invoice: { ...input().invoice, status: "disputed" } })))?.id).toBe(
      "invoice_state",
    );
    expect(
      failed(
        evaluateGuardrails(input({ invoice: { ...input().invoice, pauseUntil: "2026-12-20" } })),
      )?.detail,
    ).toContain("Paused until");
    const expired = evaluateGuardrails(
      input({ invoice: { ...input().invoice, pauseUntil: "2026-12-01" } }),
    );
    expect(expired.outcome).toBe("allow");
  });

  it("blocks reminders on or before the usual pay trigger, including pre-due dates", () => {
    const blocked = evaluateGuardrails(
      input({ invoice: { ...input().invoice, effectiveTriggerDate: TODAY } }),
    );
    expect(blocked.failedCheck).toBe("usual_pay_date");

    const futureDue = evaluateGuardrails(
      input({ invoice: { ...input().invoice, effectiveTriggerDate: "2026-12-20" } }),
    );
    expect(futureDue.failedCheck).toBe("usual_pay_date");
  });

  it("allows a due-date override once today is past that overridden trigger", () => {
    const trigger = effectiveTriggerDate({
      issueDate: "2026-12-01",
      dueDate: "2026-12-01",
      medianDaysToPay: 30,
      confidence: "high",
      graceBufferBusinessDays: 2,
      overrideTriggerRule: "use_due_date",
    });
    expect(trigger.date).toBe("2026-12-01");
    expect(trigger.usualPayDate! > TODAY).toBe(true);
    const result = evaluateGuardrails(
      input({
        customer: { isVip: false, overrideTriggerRule: "use_due_date" },
        invoice: { ...input().invoice, effectiveTriggerDate: trigger.date },
      }),
    );
    expect(result.outcome).toBe("allow");
  });

  it("routes VIP customers to manual review and does not auto-queue them", () => {
    const result = evaluateGuardrails(input({ customer: { isVip: true, overrideTriggerRule: null } }));
    expect(result.outcome).toBe("manual_review");
    expect(result.failedCheck).toBe("vip_exclusion");
    expect(result.checks.find((check) => check.id === "frequency_cap")?.status).toBe("skipped");
  });

  it("enforces the invoice gap and the one-email-per-customer-per-day cap", () => {
    const recent = evaluateGuardrails(
      input({ invoice: { ...input().invoice, lastRemindedAt: "2026-12-08" } }),
    );
    expect(recent.failedCheck).toBe("frequency_cap");

    const enoughGap = evaluateGuardrails(
      input({ invoice: { ...input().invoice, lastRemindedAt: "2026-12-06" } }),
    );
    expect(enoughGap.outcome).toBe("allow");

    const capped = evaluateGuardrails(input({ emailsToCustomerToday: 1 }));
    expect(capped.failedCheck).toBe("frequency_cap");
  });

  it("rejects write-offs, credit notes, and bank payments", () => {
    expect(evaluateGuardrails(input({ requestedAction: "write_off" })).failedCheck).toBe("capability_boundary");
    expect(evaluateGuardrails(input({ requestedAction: "credit_note" })).failedCheck).toBe("capability_boundary");
    expect(evaluateGuardrails(input({ requestedAction: "bank_payment" })).failedCheck).toBe("capability_boundary");
    expect(() => assertAllowedAction("write_off")).toThrow(/capability boundary/);
    expect(() => assertAllowedAction("draft_reminder")).not.toThrow();
  });
});

describe("plan queue", () => {
  function item(id: string, customerId: string): QueueItem {
    return {
      id,
      customerId,
      stage: { stage: 1, daysAfterTrigger: 3, label: "Friendly nudge" },
      today: TODAY,
      killSwitchEnabled: false,
      invoice: {
        status: "open",
        balanceDue: 500,
        pauseUntil: null,
        effectiveTriggerDate: "2026-12-01",
        lastRemindedAt: null,
      },
      customer: { isVip: false },
      policy: { minDaysBetweenInvoiceEmails: 7, maxEmailsPerCustomerPerDay: 1 },
    };
  }

  it("queues only one invoice per customer per day", () => {
    const plans = planQueue([item("a", "cust"), item("b", "cust")]);
    expect(plans.map((plan) => plan.action)).toEqual(["queue", "skip"]);
    expect(plans[1]?.guardrail.failedCheck).toBe("frequency_cap");
  });

  it("does not queue a VIP invoice", () => {
    const vip = item("vip", "cust");
    vip.customer = { isVip: true };
    const plans = planQueue([vip]);
    expect(plans[0]?.action).toBe("skip");
    expect(plans[0]?.guardrail.outcome).toBe("manual_review");
  });
});
