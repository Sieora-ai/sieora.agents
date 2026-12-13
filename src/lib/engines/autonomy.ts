import { addCalendarDays } from "@/lib/engines/business-days";
import { AUTONOMY_MIN_SAMPLE } from "@/lib/types";

export type ApprovalSample = {
  status: "approved" | "edited_and_approved" | string;
  reviewedAt: string;
};

export type AutonomyReadiness = {
  windowStart: string;
  sampleSize: number;
  unedited: number;
  edited: number;
  pct: number;
  threshold: number;
  ready: boolean;
};

/**
 * Share of unedited approvals over the trailing 14 days.
 * Ready requires the tenant threshold (default 95) and a minimum sample,
 * so a single approval cannot unlock autonomy.
 */
export function autonomyReadiness(
  samples: ApprovalSample[],
  today: string,
  thresholdPct: number,
): AutonomyReadiness {
  const windowStart = addCalendarDays(today, -14);
  const relevant = samples.filter((sample) => {
    const day = sample.reviewedAt.slice(0, 10);
    return day >= windowStart && day <= today && (sample.status === "approved" || sample.status === "edited_and_approved");
  });
  const unedited = relevant.filter((sample) => sample.status === "approved").length;
  const edited = relevant.length - unedited;
  const pct = relevant.length === 0 ? 0 : Math.round((unedited / relevant.length) * 1000) / 10;
  return {
    windowStart,
    sampleSize: relevant.length,
    unedited,
    edited,
    pct,
    threshold: thresholdPct,
    ready: relevant.length >= AUTONOMY_MIN_SAMPLE && pct >= thresholdPct,
  };
}

export function shouldAutoSend(input: {
  autonomyEnabled: boolean;
  readiness: AutonomyReadiness;
  supervisorPassed: boolean;
  emailScope: string;
  killSwitchEnabled: boolean;
}): boolean {
  return (
    input.autonomyEnabled &&
    input.readiness.ready &&
    input.supervisorPassed &&
    input.emailScope === "draft_and_send" &&
    !input.killSwitchEnabled
  );
}
