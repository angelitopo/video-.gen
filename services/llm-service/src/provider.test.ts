import { describe, expect, it, vi } from "vitest";
import { ScriptSchema, type LintReport, type Script, type StylePatternProfile } from "@adforge/shared-types";
import {
  MissingAnthropicApiKeyError,
  createAnthropicMessagesProvider,
  createGenerationProvider,
  deterministicGenerationProvider,
  resolveAnthropicConfig,
  type FetchLike,
  type ScriptGenerationInput
} from "./provider.js";

const styleProfile: StylePatternProfile = {
  niche: "workspace",
  hookArchetypes: [
    {
      name: "Question-led demo",
      template: "Want [desired outcome] without [common friction]?",
      whenToUse: "Problem-solution product demos"
    }
  ],
  pacing: {
    avgWordsPerSecond: 2.6,
    sentenceLength: "short",
    cutFrequency: "every 2-3 seconds"
  },
  ctaFormats: ["Tap to see the offer"],
  toneMarkers: ["direct address", "commercial disclosure"],
  structureBeats: ["ai disclosure", "hook", "demo", "claim", "cta"]
};

const generationInput: ScriptGenerationInput = {
  styleProfile,
  product: {
    title: "Adjustable Desk Shelf",
    niche: "workspace",
    country: "US"
  },
  substantiatedClaims: ["Designed to lift a monitor and organize accessories"],
  n: 1
};

const anthropicScript: Script = {
  id: "script-1",
  hook: "AI-generated ad: want a cleaner desk setup?",
  body: [
    "Watch this fictional product demo show the shelf in a workspace.",
    "Designed to lift a monitor and organize accessories"
  ],
  cta: "Tap to view this commercial offer.",
  claimsUsed: ["Designed to lift a monitor and organize accessories"]
};

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number; statusText?: string } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: init.statusText ?? "OK",
    json: async () => body,
    text: async () => JSON.stringify(body)
  } as Response;
}

describe("Anthropic Messages provider", () => {
  it("validates an explicit missing API key", () => {
    expect(() => createAnthropicMessagesProvider({ apiKey: "", fetch: vi.fn() as FetchLike }))
      .toThrow(MissingAnthropicApiKeyError);
  });

  it("resolves Anthropic config from model envs with sensible defaults", () => {
    expect(resolveAnthropicConfig({
      ANTHROPIC_API_KEY: "test-key",
      ANTHROPIC_MESSAGES_MODEL: "claude-test-messages",
      ANTHROPIC_MODEL: "claude-test-general",
      ANTHROPIC_MAX_TOKENS: "2048"
    })).toMatchObject({
      apiKey: "test-key",
      model: "claude-test-messages",
      maxTokens: 2048
    });

    expect(resolveAnthropicConfig({
      ANTHROPIC_API_KEY: "test-key",
      ANTHROPIC_MODEL: "claude-test-general"
    }).model).toBe("claude-test-general");
  });

  it("falls back to the deterministic provider when credentials are absent", () => {
    expect(createGenerationProvider({ env: {}, fetch: vi.fn() as FetchLike })).toBe(deterministicGenerationProvider);
  });

  it("sends a Messages request with required Anthropic headers and parses JSON text content", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({
      content: [
        {
          type: "text",
          text: JSON.stringify([anthropicScript])
        }
      ]
    }));
    const provider = createAnthropicMessagesProvider({
      apiKey: "test-key",
      model: "claude-test-model",
      fetch
    });

    const scripts = await provider.generateScripts(generationInput, 0);

    expect(ScriptSchema.array().parse(scripts)).toEqual([anthropicScript]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, request] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(request?.method).toBe("POST");
    expect(request?.headers).toMatchObject({
      "content-type": "application/json",
      "x-api-key": "test-key",
      "anthropic-version": "2023-06-01"
    });

    const payload = JSON.parse(String(request?.body));
    expect(payload).toMatchObject({
      model: "claude-test-model",
      max_tokens: 4096,
      temperature: 0.2
    });
    expect(payload.messages).toHaveLength(1);
    expect(payload.messages[0].content).toContain("Adjustable Desk Shelf");
    expect(payload.messages[0].content).toContain("Return only a JSON array");
  });

  it("includes lint feedback on regeneration attempts", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({
      content: [{ type: "text", text: JSON.stringify([anthropicScript]) }]
    }));
    const provider = createAnthropicMessagesProvider({ apiKey: "test-key", fetch });
    const report: LintReport = {
      passed: false,
      violations: [{ rule: "G1", pattern: "first-person experience claims" }]
    };

    await provider.generateScripts(generationInput, 1, report);

    const payload = JSON.parse(String(fetch.mock.calls[0]![1]?.body));
    expect(payload.messages[0].content).toContain("Previous attempt failed compliance lint");
    expect(payload.messages[0].content).toContain("G1");
  });

  it("surfaces non-2xx Anthropic responses without leaking the API key", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(
      { error: { message: "bad key test-key" } },
      { ok: false, status: 401, statusText: "Unauthorized" }
    ));
    const provider = createAnthropicMessagesProvider({ apiKey: "test-key", fetch });

    await expect(provider.generateScripts(generationInput, 0)).rejects.toThrow(
      "Anthropic Messages request failed with 401 Unauthorized"
    );
    await expect(provider.generateScripts(generationInput, 0)).rejects.not.toThrow("test-key");
  });
});
