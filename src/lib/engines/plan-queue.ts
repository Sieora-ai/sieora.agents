import { evaluateGuardrails, type GuardrailResult, type InvoiceGate } from "@/lib/engines/guardrails";
import type { StageDefinition } from "@/lib/types";

export type QueueItem = {
  id: string;
  customerId: string;
  stage: StageDefinition | null;
  today: string;
  killSwitchEnabled: boolean;
  invoice: InvoiceGate;
  customer: { isVip: boolean; overrideTriggerRule?: string | null };
  policy: { minDaysBetweenInvoiceEmails: number; maxEmailsPerCustomerPerDay: number };
};

export type QueuePlan = {
  id: string;
  customerId: string;
  action: "queue" | "skip";
  reason: string;
  stage: number | null;
  stageLabel: string | null;
  guardrail: GuardrailResult;
};

/**
 * Decide the queue for a tenant. A queued draft consumes the customer's
 * daily email slot so a later invoice for the same customer is capped.
 */
export function planQueue(items: QueueItem[], emailsToday: Record<string, number> = {}): QueuePlan[] {
  const counts = { ...emailsToday };
  const plans: QueuePlan[] = [];

  for (const item of items) {
    const guardrail = evaluateGuardrails({
      today: item.today,
      killSwitchEnabled: item.killSwitchEnabled,
      invoice: item.invoice,
      customer: item.customer,
      policy: item.policy,
      emailsToCustomerToday: counts[item.customerId] ?? 0,
      requestedAction: "draft_reminder",
    });

    if (guardrail.outcome !== "allow") {
      plans.push({
        id: item.id,
        customerId: item.customerId,
        action: "skip",
        reason: guardrail.checks.find((check) => check.status === "failed")?.detail ?? "Blocked",
        stage: null,
        stageLabel: null,
        guardrail,
      });
      continue;
    }

    if (!item.stage) {
      plans.push({
        id: item.id,
        customerId: item.customerId,
        action: "skip",
        reason: "Guardrails passed. The next cadence stage is not due yet.",
        stage: null,
        stageLabel: null,
        guardrail,
      });
      continue;
    }

    counts[item.customerId] = (counts[item.customerId] ?? 0) + 1;
    plans.push({
      id: item.id,
      customerId: item.customerId,
      action: "queue",
      reason: `Stage ${item.stage.stage} (${item.stage.label}) is due.`,
      stage: item.stage.stage,
      stageLabel: item.stage.label,
      guardrail,
    });
  }

  return plans;
}
