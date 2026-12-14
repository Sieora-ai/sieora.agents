import type { LlmClient } from "@/lib/engines/llm";
import { superviseDraft, supervisorNotesText, type SupervisorResult } from "@/lib/engines/supervisor";
import { formatMoneyPlain } from "@/lib/money";
import type { StageDefinition } from "@/lib/types";

export type DraftContext = {
  tenantName: string;
  customerName: string;
  contactEmail: string;
  invoiceNumber: string;
  currency: string;
  amountDue: number;
  issueDate: string;
  dueDate: string;
  stage: StageDefinition;
  templates?: Record<string, { subject?: string; body?: string }>;
};

export type ComposedDraft = {
  toEmail: string;
  subject: string;
  body: string;
  source: "template" | "llm";
  supervisor: SupervisorResult;
};

const SYSTEM = [
  "You draft polite accounts-receivable reminders for Sieora.",
  "Return JSON only: {\"subject\":\"...\",\"body\":\"...\"}.",
  "Use the invoice number, currency, and amount exactly as given.",
  "Be warm and specific. No threats, legal language, discounts, credit notes, write-offs, refunds, or bank details.",
].join(" ");

export function renderTemplate(ctx: DraftContext): { subject: string; body: string } {
  const custom = ctx.templates?.[String(ctx.stage.stage)];
  const amount = formatMoneyPlain(ctx.amountDue, ctx.currency);
  const subject =
    custom?.subject?.trim() ||
    `Invoice ${ctx.invoiceNumber} from ${ctx.tenantName}`;
  const body = custom?.body?.trim()
    ? fill(custom.body, ctx, amount)
    : builtInBody(ctx, amount);
  return { subject: fill(subject, ctx, amount), body };
}

function fill(template: string, ctx: DraftContext, amount: string): string {
  return template
    .replaceAll("{{tenantName}}", ctx.tenantName)
    .replaceAll("{{customerName}}", ctx.customerName)
    .replaceAll("{{invoiceNumber}}", ctx.invoiceNumber)
    .replaceAll("{{amount}}", amount)
    .replaceAll("{{balance}}", amount)
    .replaceAll("{{issueDate}}", ctx.issueDate)
    .replaceAll("{{dueDate}}", ctx.dueDate)
    .replaceAll("{{stageLabel}}", ctx.stage.label);
}

function builtInBody(ctx: DraftContext, amount: string): string {
  const greeting = `Hello ${ctx.customerName},`;
  const signoff = `Thank you,\n${ctx.tenantName} collections`;
  if (ctx.stage.stage <= 1) {
    return [
      greeting,
      "",
      `I hope you're well. Invoice ${ctx.invoiceNumber} for ${amount}, issued on ${ctx.issueDate}, still has ${amount} open. When you have a moment, could you arrange payment or tell us if something is holding it up?`,
      "",
      "If you have already paid, a copy of the remittance advice is enough for us to match it.",
      "",
      signoff,
    ].join("\n");
  }
  if (ctx.stage.stage === 2) {
    return [
      greeting,
      "",
      `I'm following up on invoice ${ctx.invoiceNumber} for ${amount}. The balance of ${amount} is still open on our side. Please reply with a payment date, or with the remittance advice if it has already gone through.`,
      "",
      "If any line on the invoice looks wrong, tell us and a person will review it before any further reminder.",
      "",
      signoff,
    ].join("\n");
  }
  return [
    greeting,
    "",
    `I'm writing again about invoice ${ctx.invoiceNumber}. The open balance is ${amount}. We have sent earlier notes and our records still show it as unpaid.`,
    "",
    "If payment has already been made, please send the remittance advice and we will match it. If you want to dispute the invoice, reply to this email and reminders will pause while a person looks at it.",
    "",
    signoff,
  ].join("\n");
}

export async function composeReminder(ctx: DraftContext, llm: LlmClient): Promise<ComposedDraft> {
  const fallback = renderTemplate(ctx);
  const fallbackCheck = superviseDraft({
    subject: fallback.subject,
    body: fallback.body,
    invoiceNumber: ctx.invoiceNumber,
    amountDue: ctx.amountDue,
    currency: ctx.currency,
  });

  if (llm.mode === "template") {
    return { toEmail: ctx.contactEmail, ...fallback, source: "template", supervisor: fallbackCheck };
  }

  try {
    const raw = await llm.complete({
      system: SYSTEM,
      user: JSON.stringify({
        tenantName: ctx.tenantName,
        customerName: ctx.customerName,
        invoiceNumber: ctx.invoiceNumber,
        currency: ctx.currency,
        amountDue: formatMoneyPlain(ctx.amountDue, ctx.currency),
        issueDate: ctx.issueDate,
        dueDate: ctx.dueDate,
        stage: ctx.stage,
      }),
    });
    const parsed = parseModelDraft(raw);
    if (!parsed) return packaged(ctx, fallback, "template", fallbackCheck);
    const check = superviseDraft({
      subject: parsed.subject,
      body: parsed.body,
      invoiceNumber: ctx.invoiceNumber,
      amountDue: ctx.amountDue,
      currency: ctx.currency,
    });
    if (check.status === "passed") {
      return packaged(ctx, parsed, "llm", check);
    }
    return packaged(ctx, fallback, "template", fallbackCheck);
  } catch {
    return packaged(ctx, fallback, "template", fallbackCheck);
  }
}

function packaged(
  ctx: DraftContext,
  draft: { subject: string; body: string },
  source: "template" | "llm",
  supervisor: SupervisorResult,
): ComposedDraft {
  return { toEmail: ctx.contactEmail, subject: draft.subject, body: draft.body, source, supervisor };
}

export function parseModelDraft(raw: string): { subject: string; body: string } | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/, "");
  try {
    const value = JSON.parse(cleaned) as { subject?: unknown; body?: unknown };
    if (typeof value.subject !== "string" || typeof value.body !== "string") return null;
    return { subject: value.subject.trim(), body: value.body.trim() };
  } catch {
    return null;
  }
}

export { supervisorNotesText };
