import {
  ScriptSchema,
  type LintReport,
  type Script,
  type StylePatternProfile
} from "@adforge/shared-types";
import { z } from "zod";

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_ANTHROPIC_MODEL = "claude-3-5-sonnet-latest";
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TEMPERATURE = 0.2;

export type ClaimInput = Array<string | { claim: string; evidenceNote: string }>;

export type ProductInput = {
  title: string;
  niche: string;
  country?: string;
};

export type ScriptGenerationInput = {
  styleProfile: StylePatternProfile;
  product: ProductInput;
  substantiatedClaims: ClaimInput;
  n: number;
  promptFixture?: "banned-persona-test";
};

export interface GenerationProvider {
  generateScripts(input: ScriptGenerationInput, attempt: number, report?: LintReport): Script[] | Promise<Script[]>;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface AnthropicConfig {
  apiKey: string;
  model: string;
  maxTokens: number;
  temperature: number;
  endpoint: string;
  version: string;
}

export type ProviderEnv = Partial<Record<
  | "ANTHROPIC_API_KEY"
  | "ANTHROPIC_MESSAGES_MODEL"
  | "ANTHROPIC_MODEL"
  | "ANTHROPIC_MAX_TOKENS"
  | "ANTHROPIC_TEMPERATURE"
  | "ANTHROPIC_BASE_URL"
  | "ANTHROPIC_VERSION"
  | "LLM_MODEL_CREATIVE"
  | "LLM_MODEL_STRUCTURED",
  string
>>;

export class MissingAnthropicApiKeyError extends Error {
  constructor() {
    super("ANTHROPIC_API_KEY is required to use the Anthropic Messages provider.");
    this.name = "MissingAnthropicApiKeyError";
  }
}

const AnthropicTextBlockSchema = z.object({
  type: z.literal("text"),
  text: z.string()
});

const AnthropicMessageResponseSchema = z.object({
  content: z.array(z.union([
    AnthropicTextBlockSchema,
    z.object({ type: z.string() }).passthrough()
  ]))
});

export function claimText(claim: ClaimInput[number]): string {
  return typeof claim === "string" ? claim : claim.claim;
}

function firstClaim(claims: ClaimInput): string | undefined {
  return claims.map(claimText).find((claim) => claim.length > 0);
}

function shortProductTitle(product: Pick<ProductInput, "title">): string {
  return product.title.trim().replace(/\s+/g, " ");
}

function parseNumber(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resolveEndpoint(env: ProviderEnv): string {
  const baseUrl = env.ANTHROPIC_BASE_URL?.replace(/\/+$/, "");
  return baseUrl ? `${baseUrl}/v1/messages` : ANTHROPIC_MESSAGES_URL;
}

export function resolveAnthropicConfig(env: ProviderEnv = process.env): AnthropicConfig {
  return {
    apiKey: env.ANTHROPIC_API_KEY?.trim() ?? "",
    model: env.ANTHROPIC_MESSAGES_MODEL?.trim()
      || env.ANTHROPIC_MODEL?.trim()
      || env.LLM_MODEL_CREATIVE?.trim()
      || env.LLM_MODEL_STRUCTURED?.trim()
      || DEFAULT_ANTHROPIC_MODEL,
    maxTokens: parseNumber(env.ANTHROPIC_MAX_TOKENS, DEFAULT_MAX_TOKENS),
    temperature: parseNumber(env.ANTHROPIC_TEMPERATURE, DEFAULT_TEMPERATURE),
    endpoint: resolveEndpoint(env),
    version: env.ANTHROPIC_VERSION?.trim() || ANTHROPIC_VERSION
  };
}

export const deterministicGenerationProvider: GenerationProvider = {
  generateScripts(input, attempt) {
    const substantiatedClaim = firstClaim(input.substantiatedClaims);
    const title = shortProductTitle(input.product);
    const count = input.n;

    if (input.promptFixture === "banned-persona-test" && attempt === 0) {
      return Array.from({ length: count }, (_, index) => ScriptSchema.parse({
        id: `script-${index + 1}`,
        hook: "I used this for 7 days and changed my routine.",
        body: ["The before and after is wild."],
        cta: "Tap to shop.",
        claimsUsed: substantiatedClaim ? [substantiatedClaim] : []
      }));
    }

    return Array.from({ length: count }, (_, index) => {
      const claimLine = substantiatedClaim
        ? substantiatedClaim
        : `${title} is shown in a product demonstration.`;

      return ScriptSchema.parse({
        id: `script-${index + 1}`,
        hook: `AI-generated ad: want a clearer way to see ${title}?`,
        body: [
          `Watch this fictional product demo show ${title} in a simple ${input.product.niche} setup.`,
          substantiatedClaim
            ? claimLine
            : "No performance results or statistics are claimed in this script."
        ],
        cta: "Tap to view this commercial offer.",
        claimsUsed: substantiatedClaim ? [substantiatedClaim] : []
      });
    });
  }
};

function buildScriptPrompt(input: ScriptGenerationInput, attempt: number, report?: LintReport): string {
  const claims = input.substantiatedClaims.map((claim) => {
    if (typeof claim === "string") {
      return claim;
    }

    return `${claim.claim} (evidence: ${claim.evidenceNote})`;
  });

  return [
    "Generate compliant short-form commercial scripts for a server-side ad workflow.",
    "Return only a JSON array. Do not wrap it in Markdown.",
    "Each array item must match this TypeScript shape exactly:",
    "{ id: string, hook: string, body: string[], cta: string, claimsUsed: string[] }",
    `Generate ${input.n} script(s).`,
    `Product: ${JSON.stringify(input.product)}`,
    `Style profile: ${JSON.stringify(input.styleProfile)}`,
    `Substantiated claims that may be used: ${JSON.stringify(claims)}`,
    "Rules: include an AI-generated ad disclosure in the script, avoid first-person testimonials, before/after claims, unsubstantiated performance claims, and personal results.",
    attempt > 0 && report
      ? `Previous attempt failed compliance lint. Fix these violations: ${JSON.stringify(report.violations)}`
      : undefined
  ].filter(Boolean).join("\n");
}

function extractJsonArray(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    return JSON.parse(trimmed);
  }

  const start = trimmed.indexOf("[");
  const end = trimmed.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Anthropic response did not contain a JSON array.");
  }

  return JSON.parse(trimmed.slice(start, end + 1));
}

function redactApiKey(text: string, apiKey: string): string {
  return apiKey ? text.split(apiKey).join("[redacted]") : text;
}

export function createAnthropicMessagesProvider(options: Partial<AnthropicConfig> & {
  apiKey: string;
  fetch?: FetchLike;
}): GenerationProvider {
  const config: AnthropicConfig = {
    ...resolveAnthropicConfig({}),
    ...options,
    apiKey: options.apiKey.trim()
  };

  if (!config.apiKey) {
    throw new MissingAnthropicApiKeyError();
  }

  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (!fetchImpl) {
    throw new Error("A fetch implementation is required to use the Anthropic Messages provider.");
  }

  return {
    async generateScripts(input, attempt, report) {
      const response = await fetchImpl(config.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": config.version
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: config.maxTokens,
          temperature: config.temperature,
          messages: [
            {
              role: "user",
              content: buildScriptPrompt(input, attempt, report)
            }
          ]
        })
      });

      if (!response.ok) {
        const details = redactApiKey(await response.text(), config.apiKey);
        throw new Error(`Anthropic Messages request failed with ${response.status} ${response.statusText}: ${details}`);
      }

      const body = AnthropicMessageResponseSchema.parse(await response.json());
      const text = body.content
        .filter((block): block is z.infer<typeof AnthropicTextBlockSchema> => block.type === "text")
        .map((block) => block.text)
        .join("\n");

      return ScriptSchema.array().parse(extractJsonArray(text));
    }
  };
}

export function createGenerationProvider(options: {
  env?: ProviderEnv;
  fetch?: FetchLike;
} = {}): GenerationProvider {
  const config = resolveAnthropicConfig(options.env ?? process.env);
  if (!config.apiKey) {
    return deterministicGenerationProvider;
  }

  return createAnthropicMessagesProvider({ ...config, fetch: options.fetch });
}
