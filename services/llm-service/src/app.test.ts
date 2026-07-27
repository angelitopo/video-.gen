import { describe, expect, it } from "vitest";
import {
  LintReportSchema,
  PersonaSpecSchema,
  ScenePlanSchema,
  ScriptSchema,
  StylePatternProfileSchema,
  type Product,
  type Script,
  type StylePatternProfile
} from "@adforge/shared-types";
import { createApp, type MockGenerationProvider } from "./app.js";
import { deterministicGenerationProvider } from "./provider.js";

const product: Product = {
  title: "Adjustable Desk Shelf",
  niche: "workspace",
  country: "US",
  substantiatedClaims: []
};

const substantiatedClaims = [
  "Designed to lift a monitor and organize accessories",
  "Made from powder coated steel"
];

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

const safeScript: Script = {
  id: "script-1",
  hook: "AI-generated ad: want a cleaner desk setup?",
  body: [
    "Watch this fictional product demo show the shelf in a workspace.",
    "Designed to lift a monitor and organize accessories"
  ],
  cta: "Tap to view this commercial offer.",
  claimsUsed: ["Designed to lift a monitor and organize accessories"]
};

interface InjectResult {
  statusCode: number;
  json(): any;
}

async function injectPost(path: string, payload: object): Promise<InjectResult> {
  const app = createApp({ provider: deterministicGenerationProvider });
  const response = await app.inject({
    method: "POST",
    url: path,
    payload
  });
  await app.close();
  return response;
}

describe("llm-service app", () => {
  it("creates an app factory with a health endpoint", async () => {
    const app = createApp();
    const response = await app.inject({ method: "GET", url: "/health" });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, service: "llm-service" });
  });

  it("rejects pattern extraction when the corpus has fewer than 5 distinct creatorRefs", async () => {
    const response = await injectPost("/patterns/extract", {
      transcripts: [
        { creatorRef: "creator-1", text: "Want a clearer desk setup?" },
        { creatorRef: "creator-2", text: "Watch this shelf organize a workstation." },
        { creatorRef: "creator-2", text: "Desk clutter gets a quick product demo." },
        { creatorRef: "creator-3", text: "Tap to see the commercial offer." },
        { creatorRef: "creator-4", text: "A simple accessory demo." }
      ]
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: "CORPUS_TOO_NARROW" });
  });

  it("extracts a schema-valid structural pattern profile from 5 or more creators", async () => {
    const response = await injectPost("/patterns/extract", {
      transcripts: Array.from({ length: 5 }, (_, index) => ({
        creatorRef: `creator-${index + 1}`,
        text: `Creator ${index + 1} shows a desk product with a short demo and CTA.`
      }))
    });

    expect(response.statusCode).toBe(200);
    expect(() => StylePatternProfileSchema.parse(response.json())).not.toThrow();
    expect(response.json().structureBeats).toContain("ai disclosure");
  });

  it("generates schema-valid safe scripts and pre-lints them", async () => {
    const response = await injectPost("/scripts/generate", {
      styleProfile,
      product,
      substantiatedClaims,
      n: 2
    });

    expect(response.statusCode).toBe(200);
    const scripts = response.json();
    expect(() => ScriptSchema.array().parse(scripts)).not.toThrow();
    expect(scripts).toHaveLength(2);

    for (const script of scripts) {
      const lintResponse = await injectPost("/lint/script", { script, substantiatedClaims });
      expect(lintResponse.statusCode).toBe(200);
      expect(lintResponse.json()).toEqual({ passed: true, violations: [] });
    }
  });

  it("rejects the banned prompt fixture once and returns the clean regenerated script", async () => {
    const response = await injectPost("/scripts/generate", {
      styleProfile,
      product,
      substantiatedClaims,
      n: 1,
      promptFixture: "banned-persona-test"
    });

    expect(response.statusCode).toBe(200);
    const scripts = ScriptSchema.array().parse(response.json());
    expect(scripts).toHaveLength(1);
    const script = scripts[0] as Script;
    expect(script!.hook).toContain("AI-generated ad");
    expect(`${script!.hook} ${script!.body.join(" ")}`).not.toMatch(/I used|before and after|changed my/i);
  });

  it("surfaces SCRIPT_REJECTED when regeneration also fails lint", async () => {
    const unsafeProvider: MockGenerationProvider = {
      generateScripts: () => [{
        ...safeScript,
        hook: "I used this for 7 days and changed my routine."
      }]
    };
    const app = createApp({ provider: unsafeProvider });
    const response = await app.inject({
      method: "POST",
      url: "/scripts/generate",
      payload: { styleProfile, product, substantiatedClaims, n: 1 }
    });
    await app.close();

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: "SCRIPT_REJECTED" });
  });

  it("generates schema-valid fictional personas", async () => {
    const response = await injectPost("/personas/generate", { product, niche: "workspace", n: 5 });

    expect(response.statusCode).toBe(200);
    const personas = response.json();
    expect(personas).toHaveLength(5);
    for (const persona of personas) {
      expect(() => PersonaSpecSchema.parse(persona)).not.toThrow();
      expect(persona.visualDescription).toContain("AI-generated ad disclosure");
    }
  });

  it("breaks a script into an AI-labeled scene plan", async () => {
    const persona = PersonaSpecSchema.parse({
      name: "Avery",
      ageRange: "25-34",
      vibe: "clear commercial presenter",
      setting: "workspace",
      visualDescription: "Fictional ad persona in a bright workspace.",
      angle: "shows the product in a practical setup"
    });
    const response = await injectPost("/scenes/breakdown", {
      script: safeScript,
      persona,
      productImageDesc: "the desk shelf beside a monitor",
      style: "handheld smartphone aesthetic"
    });

    expect(response.statusCode).toBe(200);
    expect(() => ScenePlanSchema.parse(response.json())).not.toThrow();
    expect(response.json().styleFlags).toEqual({
      handheldIphoneAesthetic: true,
      aigcLabeled: true
    });
  });

  it("lints scripts through the compliance endpoint", async () => {
    const response = await injectPost("/lint/script", {
      script: { ...safeScript, hook: "I used this for 7 days and changed my routine." },
      substantiatedClaims
    });

    expect(response.statusCode).toBe(200);
    const report = LintReportSchema.parse(response.json());
    expect(report.passed).toBe(false);
    expect(report.violations.some((violation) => violation.rule === "G1")).toBe(true);
  });
});
