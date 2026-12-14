import { describe, expect, it } from "vitest";
import { composeReminder, renderTemplate } from "@/lib/engines/drafter";
import { buildEditRecord } from "@/lib/engines/diff";
import { templateClient } from "@/lib/engines/llm";
import { superviseDraft } from "@/lib/engines/supervisor";
import type { DraftContext } from "@/lib/engines/drafter";

const ctx: DraftContext = {
  tenantName: "GoFlow BPO",
  customerName: "Mara Textile Co.",
  contactEmail: "ap@maratextile.example",
  invoiceNumber: "INV-1042",
  currency: "ZAR",
  amountDue: 24800,
  issueDate: "2026-11-17",
  dueDate: "2026-11-17",
  stage: { stage: 1, daysAfterTrigger: 3, label: "Friendly nudge" },
};

function supervise(body: string, subject = "Invoice INV-1042") {
  return superviseDraft({
    subject,
    body,
    invoiceNumber: "INV-1042",
    amountDue: 24800,
    currency: "ZAR",
  });
}

describe("supervisor", () => {
  it("passes a polite draft that states the invoice number and amount", () => {
    const draft = renderTemplate(ctx);
    const result = supervise(draft.body, draft.subject);
    expect(result.status).toBe("passed");
  });

  it("flags a missing invoice number or a wrong amount", () => {
    expect(supervise("Please pay ZAR 24,800.00 when you can.").status).toBe("flagged");
    expect(supervise("Invoice INV-1042 is open for ZAR 10.00.").status).toBe("flagged");
  });

  it("flags threats, discounts, credit notes, and bank details", () => {
    const base = "Invoice INV-1042 for ZAR 24,800.00 is open.";
    expect(supervise(`${base} We will take legal action.`).notes.join(" ")).toMatch(/threatening/i);
    expect(supervise(`${base} We can offer a 10% discount.`).notes.join(" ")).toMatch(/discount/i);
    expect(supervise(`${base} We will issue a credit note.`).notes.join(" ")).toMatch(/credit note/i);
    expect(supervise(`${base} Pay into bank account 12345678.`).notes.join(" ")).toMatch(/bank/i);
    expect(supervise(`${base} Our account number is on file and the reference is 99887766.`).status).toBe(
      "flagged",
    );
  });
});

describe("drafter", () => {
  it("uses the deterministic template when no model is configured", async () => {
    const draft = await composeReminder(ctx, templateClient());
    expect(draft.source).toBe("template");
    expect(draft.body).toContain("INV-1042");
    expect(draft.body).toContain("ZAR 24,800.00");
    expect(draft.supervisor.status).toBe("passed");
  });

  it("falls back to the template when a model draft fails the supervisor", async () => {
    const llm = {
      mode: "openai" as const,
      async complete() {
        return JSON.stringify({
          subject: "Pay now",
          body: "Pay invoice INV-1042 of ZAR 24,800.00 or else we will sue.",
        });
      },
    };
    const draft = await composeReminder(ctx, llm);
    expect(draft.source).toBe("template");
    expect(draft.supervisor.status).toBe("passed");
    expect(draft.body).not.toMatch(/\bsue\b/i);
  });

  it("keeps a model draft when the supervisor passes it", async () => {
    const llm = {
      mode: "anthropic" as const,
      async complete() {
        return JSON.stringify({
          subject: "Invoice INV-1042",
          body: "Hello Mara Textile Co., invoice INV-1042 for ZAR 24,800.00 is still open. Thank you.",
        });
      },
    };
    const draft = await composeReminder(ctx, llm);
    expect(draft.source).toBe("llm");
    expect(draft.supervisor.status).toBe("passed");
  });
});

describe("edit regression cases", () => {
  it("records a diff when a human edit still passes the supervisor", async () => {
    const draft = await composeReminder(ctx, templateClient());
    const edited = draft.body.replace(
      "Thank you,",
      "Please send the remittance advice when you pay.\n\nThank you,",
    );
    const record = buildEditRecord(draft.body, edited);
    expect(record.changed).toBe(true);
    expect(record.diff.some((line) => line.type === "add")).toBe(true);
    const check = supervise(edited, draft.subject);
    expect(check.status).toBe("passed");
  });

  it("flags a human edit that adds an unauthorised discount", async () => {
    const draft = await composeReminder(ctx, templateClient());
    const edited = `${draft.body}\nWe can offer a discount if you pay this week.`;
    expect(supervise(edited, draft.subject).status).toBe("flagged");
  });
});
