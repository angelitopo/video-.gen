import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { buildVideoPrompt } from "./promptBuilder.js";
import { createDefaultImageProvider, createDefaultVideoProvider, type ImageProvider, type VideoProvider } from "./providers.js";

type CreateMediaAppOptions = FastifyServerOptions & {
  imageProvider?: ImageProvider;
  videoProvider?: VideoProvider;
  webhookSecret?: string;
};

export function createMediaApp(options: CreateMediaAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  const imageProvider = options.imageProvider ?? createDefaultImageProvider();
  const videoProvider = options.videoProvider ?? createDefaultVideoProvider();
  const webhookSecret = options.webhookSecret ?? process.env.MEDIA_WEBHOOK_SECRET;

  app.get("/health", async () => ({ ok: true, service: "media-service" }));
  app.get("/jobs/:id", async (request) => ({ id: (request.params as { id: string }).id, status: "queued" }));

  app.post("/images/generate-actor", async (request, reply) => {
    const body = request.body as { prompt: string; n?: number; refImageUrl?: string };
    const result = await imageProvider.generate({ prompt: body.prompt, n: body.n ?? 1, refImageUrl: body.refImageUrl });
    return reply.code(202).send({ provider: imageProvider.name, urls: result.urls, aigcLabel: true });
  });

  app.post("/videos/generate", async (request, reply) => {
    const body = request.body as {
      plan: Parameters<typeof buildVideoPrompt>[0];
      product: Parameters<typeof buildVideoPrompt>[1];
      webhookUrl: string;
      seed?: number;
    };
    const result = await videoProvider.textToVideo({
      prompt: buildVideoPrompt(body.plan, body.product),
      durationSec: body.plan.totalDurationSec,
      aspectRatio: "9:16",
      seed: body.seed,
      webhookUrl: body.webhookUrl
    });
    return reply.code(202).send({ provider: videoProvider.name, providerJobId: result.providerJobId, aigcLabel: true });
  });

  app.post("/videos/generate-sync", async (request, reply) => {
    const body = request.body as {
      plan: Parameters<typeof buildVideoPrompt>[0];
      product: Parameters<typeof buildVideoPrompt>[1];
      webhookUrl?: string;
      seed?: number;
      timeoutMs?: number;
      pollIntervalMs?: number;
    };
    const result = await videoProvider.textToVideo({
      prompt: buildVideoPrompt(body.plan, body.product),
      durationSec: body.plan.totalDurationSec,
      aspectRatio: "9:16",
      seed: body.seed,
      webhookUrl: body.webhookUrl ?? `${process.env.APP_URL ?? "http://localhost:8083"}/webhooks/${videoProvider.name}`
    });

    if (!videoProvider.waitForResult) {
      return reply.code(202).send({ provider: videoProvider.name, providerJobId: result.providerJobId, aigcLabel: true });
    }

    const completed = await videoProvider.waitForResult(result.providerJobId, {
      timeoutMs: body.timeoutMs,
      pollIntervalMs: body.pollIntervalMs
    });
    if (completed.status !== "completed" || !completed.resultUrls?.raw) {
      return reply.code(502).send({
        provider: videoProvider.name,
        providerJobId: completed.providerJobId,
        code: "VIDEO_GENERATION_FAILED",
        error: completed.error ?? "Video generation did not return a raw video URL"
      });
    }
    return {
      provider: videoProvider.name,
      providerJobId: completed.providerJobId,
      resultUrls: completed.resultUrls,
      aigcLabel: true
    };
  });

  app.post("/webhooks/:provider", async (request, reply) => {
    const signature = request.headers["x-adforge-webhook-secret"];
    if (webhookSecret && signature !== webhookSecret) {
      return reply.code(401).send({ code: "INVALID_WEBHOOK_SECRET" });
    }
    const job = videoProvider.parseWebhook(request.headers as Record<string, string>, request.body);
    return reply.code(202).send({ accepted: true, provider: videoProvider.name, job });
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = createMediaApp({ logger: true });
  const port = Number(process.env.PORT ?? 8083);
  await app.listen({ host: "0.0.0.0", port });
}
