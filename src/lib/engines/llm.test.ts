import { describe, expect, it } from "vitest";
import {
  DEFAULT_BEDROCK_CLAUDE_MODEL_ID,
  DEFAULT_BEDROCK_ERGO_MODEL_ID,
  ERGO_MIN_OUTPUT_TOKENS,
  bedrockRequestFor,
  createLlmClient,
  resolveLlmMode,
  type BedrockConverseInput,
} from "@/lib/engines/llm";

describe("llm mode", () => {
  it("uses Bedrock only when the provider is set, and otherwise keeps the existing fallback", () => {
    expect(resolveLlmMode({})).toBe("template");
    expect(resolveLlmMode({ LLM_PROVIDER: "template", ANTHROPIC_API_KEY: "test" })).toBe("template");
    expect(resolveLlmMode({ ANTHROPIC_API_KEY: "test" })).toBe("anthropic");
    expect(resolveLlmMode({ OPENAI_API_KEY: "test" })).toBe("openai");
    expect(resolveLlmMode({ LLM_PROVIDER: "bedrock" })).toBe("bedrock");
    expect(resolveLlmMode({ LLM_PROVIDER: "bedrock", ANTHROPIC_API_KEY: "test", OPENAI_API_KEY: "test" })).toBe(
      "bedrock",
    );
    expect(resolveLlmMode({ LLM_PROVIDER: "anthropic" })).toBe("template");
  });
});

describe("bedrock provider", () => {
  it("calls the global Ergo profile first and falls back to Claude", async () => {
    const calls: BedrockConverseInput[] = [];
    const client = createLlmClient(
      {
        LLM_PROVIDER: "bedrock",
        BEDROCK_REGION: "af-south-1",
      },
      {
        converse: async (input) => {
          calls.push(input);
          if (input.modelId === DEFAULT_BEDROCK_ERGO_MODEL_ID) throw new Error("ergo unavailable");
          return "{\"subject\":\"Invoice\",\"body\":\"Hello\"}";
        },
      },
    );

    await expect(client.complete({ system: "sys", user: "user" })).resolves.toContain("Invoice");
    expect(client.mode).toBe("bedrock");
    expect(calls.map((call) => call.modelId)).toEqual([DEFAULT_BEDROCK_ERGO_MODEL_ID, DEFAULT_BEDROCK_CLAUDE_MODEL_ID]);
    expect(calls[0]?.region).toBe("af-south-1");
    expect(calls[0]?.maxTokens).toBeGreaterThanOrEqual(ERGO_MIN_OUTPUT_TOKENS);
    expect(calls[0]?.temperature).toBeUndefined();
    expect(calls[0]?.additionalModelRequestFields).toBeUndefined();
    expect(calls[1]?.temperature).toBe(0);
    expect(calls[1]?.maxTokens).toBe(800);
  });

  it("does not call Claude when Ergo returns text", async () => {
    const calls: string[] = [];
    const client = createLlmClient(
      { LLM_PROVIDER: "bedrock", BEDROCK_ERGO_MODEL_ID: "global.amazon.ergo-1.0" },
      {
        converse: async (input) => {
          calls.push(input.modelId);
          return "draft";
        },
      },
    );
    await expect(client.complete({ system: "sys", user: "user" })).resolves.toBe("draft");
    expect(calls).toEqual(["global.amazon.ergo-1.0"]);
  });

  it("honours configured model ids", () => {
    const request = bedrockRequestFor("global.amazon.ergo-custom", "sys", "user", "af-south-1");
    expect(request.maxTokens).toBe(ERGO_MIN_OUTPUT_TOKENS);
    const claude = bedrockRequestFor("global.anthropic.claude-sonnet-4-6", "sys", "user", "af-south-1");
    expect(claude.temperature).toBe(0);
    expect(claude.additionalModelRequestFields).toBeUndefined();
  });
});
