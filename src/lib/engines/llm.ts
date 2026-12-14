export type LlmMode = "anthropic" | "openai" | "template";

export type LlmClient = {
  readonly mode: LlmMode;
  complete(input: { system: string; user: string }): Promise<string>;
};

export type LlmEnv = {
  LLM_PROVIDER?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  ANTHROPIC_BASE_URL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_BASE_URL?: string;
  LLM_ZERO_DATA_RETENTION?: string;
  [key: string]: string | undefined;
};

export function resolveLlmMode(env: LlmEnv): LlmMode {
  const provider = env.LLM_PROVIDER?.trim().toLowerCase();
  if (provider === "anthropic" && env.ANTHROPIC_API_KEY) return "anthropic";
  if (provider === "openai" && env.OPENAI_API_KEY) return "openai";
  if (provider === "template") return "template";
  if (env.ANTHROPIC_API_KEY) return "anthropic";
  if (env.OPENAI_API_KEY) return "openai";
  return "template";
}

export function createLlmClient(env: LlmEnv = process.env): LlmClient {
  const mode = resolveLlmMode(env);
  if (mode === "anthropic") return anthropicClient(env);
  if (mode === "openai") return openAiClient(env);
  return templateClient();
}

export function templateClient(): LlmClient {
  return {
    mode: "template",
    async complete() {
      throw new Error("Template mode does not call a model.");
    },
  };
}

function anthropicClient(env: LlmEnv): LlmClient {
  return {
    mode: "anthropic",
    async complete({ system, user }) {
      const base = (env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "");
      const response = await fetch(`${base}/v1/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY ?? "",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: env.ANTHROPIC_MODEL || "claude-sonnet-4-5",
          max_tokens: 800,
          temperature: 0,
          system,
          messages: [{ role: "user", content: user }],
        }),
      });
      if (!response.ok) {
        throw new Error(`Anthropic request failed (${response.status})`);
      }
      const payload = (await response.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const text = payload.content?.find((block) => block.type === "text")?.text;
      if (!text) throw new Error("Anthropic response did not include text");
      return text;
    },
  };
}

function openAiClient(env: LlmEnv): LlmClient {
  return {
    mode: "openai",
    async complete({ system, user }) {
      const base = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
      const response = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${env.OPENAI_API_KEY ?? ""}`,
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL || "gpt-4.1-mini",
          temperature: 0,
          store: env.LLM_ZERO_DATA_RETENTION === "false",
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      });
      if (!response.ok) {
        throw new Error(`OpenAI request failed (${response.status})`);
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = payload.choices?.[0]?.message?.content;
      if (!text) throw new Error("OpenAI response did not include text");
      return text;
    },
  };
}
