import { describe, expect, it } from "vitest";
import { autonomyReadiness, shouldAutoSend } from "@/lib/engines/autonomy";
import { resolveLlmMode } from "@/lib/engines/llm";

describe("autonomy readiness", () => {
  const today = "2026-12-13";

  it("tracks unedited approvals over 14 days against the threshold", () => {
    const samples = [
      ...Array.from({ length: 8 }, (_, index) => ({
        status: "approved" as const,
        reviewedAt: `2026-12-${String(index + 1).padStart(2, "0")}`,
      })),
      { status: "edited_and_approved" as const, reviewedAt: "2026-12-10" },
      { status: "edited_and_approved" as const, reviewedAt: "2026-12-11" },
      { status: "approved" as const, reviewedAt: "2026-10-01" },
    ];
    const readiness = autonomyReadiness(samples, today, 95);
    expect(readiness.sampleSize).toBe(10);
    expect(readiness.unedited).toBe(8);
    expect(readiness.pct).toBe(80);
    expect(readiness.ready).toBe(false);
  });

  it("is ready only when the sample is large enough and the threshold is met", () => {
    const samples = Array.from({ length: 10 }, () => ({
      status: "approved" as const,
      reviewedAt: "2026-12-12",
    }));
    const readiness = autonomyReadiness(samples, today, 95);
    expect(readiness.pct).toBe(100);
    expect(readiness.ready).toBe(true);
    expect(
      shouldAutoSend({
        autonomyEnabled: true,
        readiness,
        supervisorPassed: true,
        emailScope: "draft_and_send",
        killSwitchEnabled: false,
      }),
    ).toBe(true);
    expect(
      shouldAutoSend({
        autonomyEnabled: false,
        readiness,
        supervisorPassed: true,
        emailScope: "draft_and_send",
        killSwitchEnabled: false,
      }),
    ).toBe(false);
  });
});

describe("llm mode", () => {
  it("stays on the template when no API key is configured", () => {
    expect(resolveLlmMode({})).toBe("template");
    expect(resolveLlmMode({ ANTHROPIC_API_KEY: "test" })).toBe("anthropic");
    expect(resolveLlmMode({ OPENAI_API_KEY: "test", LLM_PROVIDER: "template" })).toBe("template");
  });
});
