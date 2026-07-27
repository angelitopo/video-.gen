import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { lintScript } from "@adforge/compliance";
import {
  PersonaSpecSchema,
  ProductSchema,
  ScenePlanSchema,
  ScriptSchema,
  StylePatternProfileSchema,
  type LintReport,
  type PersonaSpec,
  type ScenePlan,
  type Script,
  type StylePatternProfile
} from "@adforge/shared-types";
import { z } from "zod";
import {
  claimText,
  createGenerationProvider,
  type ClaimInput,
  type GenerationProvider,
  type ProductInput,
  type ScriptGenerationInput
} from "./provider.js";

const TranscriptSchema = z.object({
  creatorRef: z.string().min(1),
  text: z.string().min(1),
  metrics: z.record(z.unknown()).optional()
});

const PatternsExtractRequestSchema = z.object({
  transcripts: z.array(TranscriptSchema).min(1)
});

const ScriptsGenerateRequestSchema = z.object({
  styleProfile: StylePatternProfileSchema,
  product: ProductSchema,
  substantiatedClaims: z.array(z.union([
    z.string().min(1),
    z.object({ claim: z.string().min(1), evidenceNote: z.string().min(1) })
  ])).default([]),
  n: z.number().int().min(1).max(10).default(1),
  promptFixture: z.enum(["banned-persona-test"]).optional()
});

const PersonasGenerateRequestSchema = z.object({
  product: ProductSchema,
  niche: z.string().min(1).optional(),
  n: z.number().int().min(1).max(10).default(5)
});

const ScenesBreakdownRequestSchema = z.object({
  script: ScriptSchema,
  persona: PersonaSpecSchema,
  productImageDesc: z.string().min(1),
  style: z.string().min(1).optional()
});

const LintScriptRequestSchema = z.object({
  script: ScriptSchema,
  substantiatedClaims: z.array(z.union([
    z.string().min(1),
    z.object({ claim: z.string().min(1), evidenceNote: z.string().min(1) })
  ])).default([])
});

type Transcript = z.infer<typeof TranscriptSchema>;
export type MockGenerationProvider = GenerationProvider;

interface CreateAppOptions {
  provider?: GenerationProvider;
  logger?: boolean;
}

function shortProductTitle(product: Pick<ProductInput, "title">): string {
  return product.title.trim().replace(/\s+/g, " ");
}

function extractProfile(transcripts: Transcript[]): StylePatternProfile {
  const words = transcripts.flatMap((transcript) => transcript.text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const niche = words.includes("desk") || words.includes("office") ? "workspace" : "general commerce";

  return StylePatternProfileSchema.parse({
    niche,
    hookArchetypes: [
      {
        name: "Question-led demo",
        template: "Want [desired outcome] without [common friction]?",
        whenToUse: "Open with a practical problem before showing the product."
      },
      {
        name: "Watch this setup",
        template: "Watch how [product] handles [use case].",
        whenToUse: "Use when the product benefit can be demonstrated visually."
      }
    ],
    pacing: {
      avgWordsPerSecond: 2.6,
      sentenceLength: "short",
      cutFrequency: "every 2-3 seconds"
    },
    ctaFormats: ["Tap to see the offer", "Shop the disclosed AI-generated ad"],
    toneMarkers: ["direct address", "demonstration-led", "commercial disclosure"],
    structureBeats: ["ai disclosure", "hook", "product demo", "substantiated claim", "offer", "cta"]
  });
}

function generatePersonas(product: Pick<ProductInput, "title" | "niche">, niche: string, n: number): PersonaSpec[] {
  const names = ["Avery", "Jordan", "Riley", "Morgan", "Casey", "Taylor", "Quinn", "Jamie", "Reese", "Skyler"];
  const angles = [
    "shows the product in a practical setup",
    "frames the product as a giftable find",
    "demonstrates the main feature without personal results",
    "highlights how the offer is presented",
    "shows scale, texture, and everyday use"
  ];

  return Array.from({ length: n }, (_, index) => PersonaSpecSchema.parse({
    name: names[index] ?? `Persona ${index + 1}`,
    ageRange: index % 2 === 0 ? "25-34" : "35-44",
    vibe: "clear, friendly commercial presenter",
    setting: niche || product.niche,
    visualDescription: `Fictional ad persona presenting ${shortProductTitle(product)} in a bright casual setting with visible AI-generated ad disclosure.`,
    angle: angles[index % angles.length]
  }));
}

function breakdownScenes(script: Script, persona: PersonaSpec, productImageDesc: string, style?: string): ScenePlan {
  const lines = [script.hook, ...script.body, script.cta].slice(0, 6);
  const duration = Math.min(30, Math.max(15, lines.length * 4));

  return ScenePlanSchema.parse({
    totalDurationSec: duration,
    aspectRatio: "9:16",
    scenes: lines.map((line, index) => ({
      sceneNumber: index + 1,
      durationSec: Number((duration / lines.length).toFixed(1)),
      cameraFrame: index === 0 ? "tight handheld vertical frame" : "medium handheld vertical frame",
      action: index === 0
        ? `${persona.name} presents the disclosed AI-generated ad setup.`
        : `Show ${productImageDesc} while demonstrating the commercial beat.`,
      onScreenText: index === 0 ? "AI-generated ad" : undefined,
      voiceoverLine: line,
      notesForModel: style ?? "handheld smartphone aesthetic, natural imperfect lighting, casual environment"
    })),
    persona,
    styleFlags: {
      handheldIphoneAesthetic: true,
      aigcLabeled: true
    }
  });
}

function validateBody<T>(schema: z.ZodType<T>, body: unknown): T {
  return schema.parse(body);
}

export function createApp(options: CreateAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  const provider = options.provider ?? createGenerationProvider();

  app.setErrorHandler((error: FastifyError | z.ZodError, _request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        code: "INVALID_REQUEST",
        message: "Request body failed validation.",
        issues: error.issues
      });
    }

    return reply.send(error);
  });

  app.get("/health", async () => ({ ok: true, service: "llm-service" }));

  app.post("/patterns/extract", async (request, reply) => {
    const body = validateBody(PatternsExtractRequestSchema, request.body);
    const distinctCreators = new Set(body.transcripts.map((transcript) => transcript.creatorRef)).size;

    if (distinctCreators < 5) {
      return reply.code(422).send({
        code: "CORPUS_TOO_NARROW",
        message: "Pattern extraction requires transcripts from at least 5 distinct creators."
      });
    }

    return extractProfile(body.transcripts);
  });

  app.post("/scripts/generate", async (request, reply) => {
    const body = validateBody(ScriptsGenerateRequestSchema, request.body);
    const product = ProductSchema.parse(body.product);
    const generationInput: ScriptGenerationInput = {
      ...body,
      product,
      substantiatedClaims: body.substantiatedClaims ?? [],
      n: body.n ?? 1
    };
    const allowedClaims = generationInput.substantiatedClaims.map(claimText);
    let lastReports: LintReport[] = [];

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const scripts = await provider.generateScripts(generationInput, attempt, lastReports.find((report) => !report.passed));
      const parsedScripts = z.array(ScriptSchema).parse(scripts);
      const reports = parsedScripts.map((script) => lintScript(script, allowedClaims));

      if (reports.every((report) => report.passed)) {
        return parsedScripts;
      }

      lastReports = reports;
    }

    return reply.code(422).send({
      code: "SCRIPT_REJECTED",
      message: "Generated script failed compliance lint after regeneration.",
      reports: lastReports
    });
  });

  app.post("/personas/generate", async (request) => {
    const body = validateBody(PersonasGenerateRequestSchema, request.body);
    const product = ProductSchema.parse(body.product);
    return generatePersonas(product, body.niche ?? product.niche, body.n ?? 5);
  });

  app.post("/scenes/breakdown", async (request) => {
    const body = validateBody(ScenesBreakdownRequestSchema, request.body);
    return breakdownScenes(body.script, body.persona, body.productImageDesc, body.style);
  });

  app.post("/lint/script", async (request) => {
    const body = validateBody(LintScriptRequestSchema, request.body);
    return lintScript(body.script, (body.substantiatedClaims ?? []).map(claimText));
  });

  return app;
}
