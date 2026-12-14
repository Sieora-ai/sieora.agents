import { diffCalendarDays } from "@/lib/engines/business-days";
import { DEFAULT_STAGES, type StageDefinition } from "@/lib/types";

export function parseStages(value: unknown): StageDefinition[] {
  if (!Array.isArray(value) || value.length === 0) return DEFAULT_STAGES;
  const stages: StageDefinition[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") return DEFAULT_STAGES;
    const stage = Number((row as StageDefinition).stage);
    const daysAfterTrigger = Number((row as StageDefinition).daysAfterTrigger);
    const label = String((row as StageDefinition).label ?? `Stage ${stage}`);
    if (!Number.isInteger(stage) || stage < 1) return DEFAULT_STAGES;
    if (!Number.isInteger(daysAfterTrigger) || daysAfterTrigger < 0) return DEFAULT_STAGES;
    stages.push({ stage, daysAfterTrigger, label });
  }
  return stages.sort((a, b) => a.stage - b.stage);
}

/** Next unsent stage, in order. Stages are never skipped. */
export function nextDueStage(input: {
  today: string;
  effectiveTriggerDate: string;
  reminderStage: number;
  stages: StageDefinition[];
}): StageDefinition | null {
  const next = [...input.stages]
    .sort((a, b) => a.stage - b.stage)
    .find((stage) => stage.stage === input.reminderStage + 1);
  if (!next) return null;
  const elapsed = diffCalendarDays(input.today, input.effectiveTriggerDate);
  if (elapsed >= next.daysAfterTrigger) return next;
  return null;
}
