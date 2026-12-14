import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ConverseCommandOutput,
} from "@aws-sdk/client-bedrock-runtime";
import defaults from "../../../bedrock-models.json";

export type LlmMode = "anthropic" | "openai" | "bedrock" | "template";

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
  BEDROCK_REGION?: string;
  AWS_REGION?: string;
  BEDROCK_MODEL_ID?: string;
  BEDROCK_ERGO_MODEL_ID?: string;
  BEDROCK_CLAUDE_MODEL_ID?: string;
  [key: string]: string | undefined;
};

export const DEFAULT_BEDROCK_REGION = defaults.region;
export const DEFAULT_BEDROCK_ERGO_MODEL_ID = defaults.ergoModelId;
export const DEFAULT_BEDROCK_CLAUDE_MODEL_ID = defaults.claudeModelId;

/** Ergo reasons before it answers, and a lower output cap returns an error. */
export const ERGO_MIN_OUTPUT_TOKENS = 8192;

export type BedrockConverseInput = {
  region: string;
  modelId: string;
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
  additionalModelRequestFields?: Record<string, string>;
};

export type BedrockConverse = (input: BedrockConverseInput) => Promise<string>;

export type LlmDeps = {
  converse?: BedrockConverse;
};

export function resolveLlmMode(env: LlmEnv): LlmMode {
  const provider = env.LLM_PROVIDER?.trim().toLowerCase();
  if (provider === "bedrock") return "bedrock";
  if (provider === "anthropic" && env.ANTHROPIC_API_KEY) return "anthropic";
  if (provider === "openai" && env.OPENAI_API_KEY) return "openai";
  if (provider === "template") return "template";
  if (env.ANTHROPIC_API_KEY) return "anthropic";
  if (env.OPENAI_API_KEY) return "openai";
  return "template";
}

export function bedrockRegion(env: LlmEnv): string {
  return env.BEDROCK_REGION?.trim() || env.AWS_REGION?.trim() || DEFAULT_BEDROCK_REGION;
}

export function bedrockModelIds(env: LlmEnv): { ergo: string; claude: string } {
  return {
    ergo: env.BEDROCK_ERGO_MODEL_ID?.trim() || env.BEDROCK_MODEL_ID?.trim() || DEFAULT_BEDROCK_ERGO_MODEL_ID,
    claude: env.BEDROCK_CLAUDE_MODEL_ID?.trim() || DEFAULT_BEDROCK_CLAUDE_MODEL_ID,
  };
}

export function bedrockRequestFor(modelId: string, system: string, user: string, region: string): BedrockConverseInput {
  const ergo = isErgoModel(modelId);
  // Ergo's Converse sample omits temperature. Reasoning uses part of maxTokens, so the cap stays at 8192.
  return {
    region,
    modelId,
    system,
    user,
    maxTokens: ergo ? ERGO_MIN_OUTPUT_TOKENS : 800,
    ...(ergo ? {} : { temperature: 0 }),
  };
}

export function createLlmClient(env: LlmEnv = process.env, deps: LlmDeps = {}): LlmClient {
  const mode = resolveLlmMode(env);
  if (mode === "anthropic") return anthropicClient(env);
  if (mode === "openai") return openAiClient(env);
  if (mode === "bedrock") return bedrockClient(env, deps.converse ?? defaultBedrockConverse);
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

function isErgoModel(modelId: string): boolean {
  return modelId.includes("amazon.ergo");
}

const bedrockClients = new Map<string, BedrockRuntimeClient>();

export async function defaultBedrockConverse(input: BedrockConverseInput): Promise<string> {
  let client = bedrockClients.get(input.region);
  if (!client) {
    client = new BedrockRuntimeClient({ region: input.region });
    bedrockClients.set(input.region, client);
  }
  let response: ConverseCommandOutput;
  try {
    response = await client.send(
      new ConverseCommand({
        modelId: input.modelId,
        system: [{ text: input.system }],
        messages: [{ role: "user", content: [{ text: input.user }] }],
        inferenceConfig: {
          maxTokens: input.maxTokens,
          ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        },
        ...(input.additionalModelRequestFields
          ? { additionalModelRequestFields: input.additionalModelRequestFields }
          : {}),
      }),
    );
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    throw new Error(`Bedrock request failed for ${input.modelId} (${name})`);
  }
  const text = textFromConverse(response);
  if (!text) throw new Error(`Bedrock response from ${input.modelId} did not include text`);
  return text;
}

function textFromConverse(response: ConverseCommandOutput): string {
  const blocks = response.output?.message?.content ?? [];
  return blocks
    .map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
    .filter((part) => part.length > 0)
    .join("\n")
    .trim();
}

function bedrockClient(env: LlmEnv, converse: BedrockConverse): LlmClient {
  const region = bedrockRegion(env);
  const models = bedrockModelIds(env);
  return {
    mode: "bedrock",
    async complete({ system, user }) {
      try {
        return await converse(bedrockRequestFor(models.ergo, system, user, region));
      } catch (primaryError) {
        if (!models.claude || models.claude === models.ergo) throw primaryError;
        return converse(bedrockRequestFor(models.claude, system, user, region));
      }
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
