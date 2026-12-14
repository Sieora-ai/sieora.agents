import { describe, expect, it } from "vitest";
import { addBusinessDays } from "@/lib/engines/business-days";
import { classifyReplyText, triageReply } from "@/lib/engines/reply-triage";

const TODAY = "2026-12-11";
const HOLIDAYS = new Set(["2026-12-16"]);

describe("reply triage state machine", () => {
  it("pauses proof of payment for five business days and flags a cash match", () => {
    const result = triageReply({ classification: "proof_of_payment", today: TODAY, holidays: HOLIDAYS });
    expect(result.invoicePatch.status).toBe("paused");
    expect(result.invoicePatch.pauseUntil).toBe(addBusinessDays(TODAY, 5, HOLIDAYS));
    expect(result.invoicePatch.pauseUntil).toBe("2026-12-21");
    expect(result.actionTaken).toBe("paused_for_cash_matching");
    expect(result.escalateToHuman).toBe(true);
    expect(result.cancelPendingDrafts).toBe(true);
    expect(result.autoReply).toBe(false);
  });

  it("marks a dispute and halts reminders", () => {
    const result = triageReply({ classification: "dispute", today: TODAY });
    expect(result.invoicePatch).toEqual({ status: "disputed", pauseUntil: null });
    expect(result.actionTaken).toBe("halted_reminders_escalated");
    expect(result.escalateToHuman).toBe(true);
    expect(result.cancelPendingDrafts).toBe(true);
    expect(result.autoReply).toBe(false);
  });

  it("pauses a promise until the promised date plus one business day", () => {
    const friday = triageReply({
      classification: "promise_to_pay",
      today: TODAY,
      promisedDate: "2026-12-11",
    });
    expect(friday.invoicePatch.pauseUntil).toBe("2026-12-14");
    expect(friday.invoicePatch.status).toBe("paused");

    const saturday = triageReply({
      classification: "promise_to_pay",
      today: TODAY,
      promisedDate: "2026-12-12",
    });
    expect(saturday.invoicePatch.pauseUntil).toBe("2026-12-14");
  });

  it("escalates a promise that has no date and does not invent one", () => {
    const result = triageReply({ classification: "promise_to_pay", today: TODAY });
    expect(result.invoicePatch).toEqual({});
    expect(result.actionTaken).toBe("escalate_missing_promise_date");
    expect(result.escalateToHuman).toBe(true);
  });

  it("defers an out-of-office reply until the return date", () => {
    const result = triageReply({
      classification: "out_of_office",
      today: TODAY,
      returnDate: "2026-12-22",
    });
    expect(result.invoicePatch.status).toBe("paused");
    expect(result.invoicePatch.pauseUntil).toBe("2026-12-21");
    expect(result.actionTaken).toBe("deferred_until_return_date");
    expect(result.autoReply).toBe(false);
  });

  it("routes an unknown reply to a person without changing the invoice or auto-replying", () => {
    const result = triageReply({ classification: "unknown", today: TODAY });
    expect(result.invoicePatch).toEqual({});
    expect(result.actionTaken).toBe("routed_to_human_review");
    expect(result.escalateToHuman).toBe(true);
    expect(result.autoReply).toBe(false);
    expect(result.cancelPendingDrafts).toBe(false);
  });
});

describe("reply classifier", () => {
  it("classifies the demo phrases and extracts dates", () => {
    expect(classifyReplyText("Please find proof of payment attached").classification).toBe("proof_of_payment");
    expect(classifyReplyText("We dispute this invoice, the hours are wrong").classification).toBe("dispute");
    expect(classifyReplyText("We will pay on 2026-12-20")).toEqual({
      classification: "promise_to_pay",
      promisedDate: "2026-12-20",
      returnDate: null,
    });
    expect(classifyReplyText("I am out of office until 20 December 2026").classification).toBe("out_of_office");
    expect(classifyReplyText("I am out of office until 20 December 2026").returnDate).toBe("2026-12-20");
    expect(classifyReplyText("Thanks, received").classification).toBe("unknown");
  });
});
