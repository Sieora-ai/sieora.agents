import { describe, expect, it } from "vitest";
import { addBusinessDays, addCalendarDays } from "@/lib/engines/business-days";
import { effectiveTriggerDate, median, profilePayments } from "@/lib/engines/payment-profiler";

const AS_OF = "2026-12-13";

describe("payment profiler", () => {
  it("returns an exact median for odd and even samples", () => {
    expect(median([10, 12, 40])).toBe(12);
    expect(median([10, 20, 30, 40])).toBe(25);
    expect(median([])).toBeNull();
  });

  it("marks fewer than three paid invoices as low confidence", () => {
    const profile = profilePayments(
      [
        { issueDate: "2026-10-01", paidDate: "2026-10-12" },
        { issueDate: "2026-11-01", paidDate: "2026-11-20" },
      ],
      AS_OF,
    );
    expect(profile.paidInvoiceCount).toBe(2);
    expect(profile.confidence).toBe("low");
    expect(profile.medianDaysToPay).toBe(15);
    expect(profile.slowestDaysToPay).toBe(19);
  });

  it("uses a high-confidence median, slowest pay, and typical day from the last 12 months", () => {
    const profile = profilePayments(
      [
        { issueDate: "2026-01-01", paidDate: "2026-01-15" },
        { issueDate: "2026-03-02", paidDate: "2026-03-18" },
        { issueDate: "2026-06-10", paidDate: "2026-06-26" },
        { issueDate: "2024-01-01", paidDate: "2024-01-20" },
      ],
      AS_OF,
    );
    expect(profile.paidInvoiceCount).toBe(3);
    expect(profile.confidence).toBe("high");
    expect(profile.medianDaysToPay).toBe(16);
    expect(profile.slowestDaysToPay).toBe(16);
    expect(profile.typicalDayOfMonth).toBe(18);
  });

  it("drops payments older than 12 months and payments after the as-of date", () => {
    const profile = profilePayments(
      [
        { issueDate: "2024-12-01", paidDate: "2024-12-20" },
        { issueDate: "2026-12-01", paidDate: "2026-12-20" },
        { issueDate: "2026-11-01", paidDate: "2026-11-10" },
        { issueDate: "2026-10-01", paidDate: "2026-10-11" },
        { issueDate: "2026-09-01", paidDate: "2026-09-12" },
      ],
      AS_OF,
    );
    expect(profile.paidInvoiceCount).toBe(3);
    expect(profile.confidence).toBe("high");
  });

  it("falls back to the due date when confidence is low, even if a median exists", () => {
    const trigger = effectiveTriggerDate({
      issueDate: "2026-12-01",
      dueDate: "2026-12-01",
      medianDaysToPay: 21,
      confidence: "low",
      graceBufferBusinessDays: 2,
    });
    expect(trigger.basis).toBe("due_date");
    expect(trigger.date).toBe("2026-12-01");
  });

  it("waits until the usual pay date plus the business-day grace buffer on due-on-receipt invoices", () => {
    const trigger = effectiveTriggerDate({
      issueDate: "2026-12-01",
      dueDate: "2026-12-01",
      medianDaysToPay: 4,
      confidence: "high",
      graceBufferBusinessDays: 2,
    });
    const usual = addCalendarDays("2026-12-01", 4);
    expect(usual).toBe("2026-12-05");
    expect(trigger.usualPayDate).toBe(usual);
    expect(trigger.date).toBe(addBusinessDays(usual, 2));
    expect(trigger.date > "2026-12-01").toBe(true);
    expect(trigger.basis).toBe("usual_pay_plus_grace");
  });

  it("never lands before the usual pay date or the due date", () => {
    const trigger = effectiveTriggerDate({
      issueDate: "2026-11-01",
      dueDate: "2026-12-20",
      medianDaysToPay: 10,
      confidence: "high",
      graceBufferBusinessDays: 2,
    });
    expect(trigger.date >= "2026-12-20").toBe(true);
    expect(trigger.date >= trigger.usualPayDate!).toBe(true);
  });

  it("honours an explicit due-date override and a pre-due override", () => {
    const due = effectiveTriggerDate({
      issueDate: "2026-12-01",
      dueDate: "2026-12-01",
      medianDaysToPay: 18,
      confidence: "high",
      graceBufferBusinessDays: 2,
      overrideTriggerRule: "use_due_date",
    });
    expect(due.date).toBe("2026-12-01");
    expect(due.basis).toBe("due_date");

    const pre = effectiveTriggerDate({
      issueDate: "2026-12-01",
      dueDate: "2026-12-20",
      medianDaysToPay: 18,
      confidence: "high",
      graceBufferBusinessDays: 2,
      overrideTriggerRule: "allow_pre_due",
    });
    expect(pre.date).toBe("2026-12-01");
    expect(pre.basis).toBe("pre_due_override");
  });

  it("skips the public holiday when the grace buffer is counted in business days", () => {
    const trigger = effectiveTriggerDate({
      issueDate: "2026-12-14",
      dueDate: "2026-12-14",
      medianDaysToPay: 1,
      confidence: "high",
      graceBufferBusinessDays: 1,
      holidays: new Set(["2026-12-16"]),
    });
    expect(trigger.usualPayDate).toBe("2026-12-15");
    expect(trigger.date).toBe("2026-12-17");
  });
});
