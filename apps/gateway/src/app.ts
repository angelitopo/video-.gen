import Fastify, { type FastifyReply, type FastifyRequest, type FastifyServerOptions } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { eq } from "drizzle-orm";
import { assets, createDb } from "@adforge/db";
import { CreateCampaignRequestSchema, LaunchCampaignRequestSchema } from "@adforge/shared-types";
import { buckets, getObject } from "@adforge/storage";
import { createSessionToken, resolveAuthConfig, verifyPassword, verifySessionToken } from "./auth.js";
import { createInMemoryCampaignRepository, type CampaignRepository } from "./campaignRepository.js";
import { getProviderCredentialGroups } from "./credentials.js";
import { createCampaignEventBus, type CampaignEventBus } from "./eventBus.js";
import { createNoopPipelineLauncher, type PipelineLauncher } from "./pipelineLauncher.js";
import { registerServiceProxyRoutes, type ServiceFetch } from "./serviceProxy.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readUuidParam(params: unknown): string | undefined {
  if (!params || typeof params !== "object" || !("id" in params)) return undefined;
  const id = (params as { id?: unknown }).id;
  return typeof id === "string" && uuidPattern.test(id) ? id : undefined;
}

function shouldUseSecureCookies() {
  const explicit = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  const appUrl = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
  return appUrl.startsWith("https://");
}

export async function buildGatewayApp(options: FastifyServerOptions & {
  serviceFetch?: ServiceFetch;
  campaigns?: CampaignRepository;
  eventBus?: CampaignEventBus;
  pipelineLauncher?: PipelineLauncher;
} = {}) {
  const app = Fastify(options);
  const campaigns = options.campaigns ?? createInMemoryCampaignRepository();
  const eventBus = options.eventBus ?? createCampaignEventBus();
  const pipelineLauncher = options.pipelineLauncher ?? createNoopPipelineLauncher();

  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  app.addHook("onClose", async () => {
    await pipelineLauncher.close();
  });

  app.get("/health", async () => ({
    ok: true,
    service: "gateway",
    time: new Date().toISOString()
  }));

  app.post("/api/auth/login", async (request, reply) => {
    const body = request.body as { email?: string; password?: string };
    const auth = resolveAuthConfig();
    if (!auth.passwordHash || !auth.sessionSecret) {
      return reply.code(503).send({ code: "AUTH_NOT_CONFIGURED" });
    }
    if (body.email !== auth.ownerEmail || !body.password || !verifyPassword(body.password, auth.passwordHash)) {
      return reply.code(401).send({ code: "INVALID_LOGIN" });
    }
    const token = createSessionToken(body.email, auth.sessionSecret);
    reply.setCookie("adforge_session", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: shouldUseSecureCookies(),
      path: "/"
    });
    return { ok: true, email: body.email };
  });

  app.get("/api/auth/session", async (request) => {
    const auth = resolveAuthConfig();
    const token = request.cookies.adforge_session;
    const session = token && auth.sessionSecret ? verifySessionToken(token, auth.sessionSecret) : undefined;
    return { authenticated: Boolean(session), email: session?.email };
  });

  app.post("/api/auth/logout", async (_request, reply) => {
    reply.clearCookie("adforge_session", { path: "/" });
    return { ok: true };
  });

  async function requireOwnerSession(request: FastifyRequest, reply: FastifyReply) {
    const auth = resolveAuthConfig();
    if (!auth.passwordHash || !auth.sessionSecret) {
      return;
    }
    const token = request.cookies.adforge_session;
    const session = token ? verifySessionToken(token, auth.sessionSecret) : undefined;
    if (!session || session.email !== auth.ownerEmail) {
      return reply.code(401).send({ code: "OWNER_SESSION_REQUIRED" });
    }
  }

  app.get("/api/products", async () => ({
    items: await campaigns.listProducts()
  }));

  app.get("/api/campaigns", async () => ({
    items: await campaigns.listCampaigns(),
    pipelineHealth: {
      postgres: "configured",
      redis: "configured",
      minio: "configured"
    }
  }));

  app.get("/api/costs/summary", async () => {
    const items = await campaigns.listCampaigns();
    return {
      campaigns: items.length,
      tokens: items.reduce((total, campaign) => total + campaign.spend.tokens, 0),
      providerCredits: items.reduce((total, campaign) => total + campaign.spend.providerCredits, 0),
      mode: "mock-safe"
    };
  });

  app.get("/api/settings/credentials", { preHandler: requireOwnerSession }, async () => ({
    groups: getProviderCredentialGroups()
  }));

  async function streamAssetObject(request: FastifyRequest, reply: FastifyReply, disposition: "attachment" | "inline") {
    const id = readUuidParam(request.params);
    if (!id) return reply.code(400).send({ code: "INVALID_ASSET_ID" });
    const db = createDb();
    const [asset] = await db.select().from(assets).where(eq(assets.id, id)).limit(1);
    if (!asset) return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
    const range = typeof request.headers.range === "string" ? request.headers.range : undefined;
    const object = await getObject({
      bucket: buckets.final,
      key: asset.objectKey,
      range
    });
    if (!object.Body) return reply.code(404).send({ code: "ASSET_BODY_NOT_FOUND" });
    const filename = asset.objectKey.split("/").filter(Boolean).at(-1) ?? "adforge-video.mp4";
    if (object.ContentRange) reply.code(206).header("content-range", object.ContentRange);
    if (object.AcceptRanges) reply.header("accept-ranges", object.AcceptRanges);
    if (object.ContentLength !== undefined) reply.header("content-length", String(object.ContentLength));
    return reply
      .header("content-type", object.ContentType ?? "video/mp4")
      .header("content-disposition", `${disposition}; filename="${filename.replace(/"/g, "")}"`)
      .send(object.Body);
  }

  app.get("/api/assets/:id/download", { preHandler: requireOwnerSession }, async (request, reply) => {
    return streamAssetObject(request, reply, "attachment");
  });

  app.get("/api/assets/:id/preview", { preHandler: requireOwnerSession }, async (request, reply) => {
    return streamAssetObject(request, reply, "inline");
  });

  app.get("/api/health/services", async () => ({
    services: ["analytics", "llm", "media", "publish"],
    mode: "gateway-routed"
  }));

  registerServiceProxyRoutes(app, options.serviceFetch);

  app.post("/api/campaigns", { preHandler: requireOwnerSession }, async (request, reply) => {
    const parsed = CreateCampaignRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ code: "INVALID_CAMPAIGN", issues: parsed.error.issues });
    }
    const campaign = await campaigns.createCampaign(parsed.data);
    for (const event of campaign.events) {
      eventBus.emit(campaign.id, event);
    }
    return reply.code(201).send(campaign);
  });

  app.post("/api/campaigns/:id/launch", { preHandler: requireOwnerSession }, async (request, reply) => {
    const id = readUuidParam(request.params);
    if (!id) return reply.code(400).send({ code: "INVALID_CAMPAIGN_ID" });
    const parsed = LaunchCampaignRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ code: "INVALID_LAUNCH", issues: parsed.error.issues });
    }
    const campaign = await campaigns.launchCampaign?.(id);
    if (!campaign) return reply.code(404).send({ code: "CAMPAIGN_NOT_FOUND" });
    if (parsed.data.launchMode !== "draft_only") {
      await pipelineLauncher.launch({
        campaignId: id,
        corpusIds: parsed.data.corpusIds
      });
    }
    const latest = campaign.events[campaign.events.length - 1];
    if (latest) eventBus.emit(id, latest);
    return reply.code(202).send({ campaign, launch: parsed.data });
  });

  app.get("/api/campaigns/:id", async (request, reply) => {
    const id = readUuidParam(request.params);
    if (!id) return reply.code(400).send({ code: "INVALID_CAMPAIGN_ID" });
    const campaign = await campaigns.getCampaign(id);
    if (!campaign) return reply.code(404).send({ code: "CAMPAIGN_NOT_FOUND" });
    return campaign;
  });

  app.get("/api/campaigns/:id/events", async (request, reply) => {
    const id = readUuidParam(request.params);
    if (!id) return reply.code(400).send({ code: "INVALID_CAMPAIGN_ID" });
    const once = request.query && typeof request.query === "object" && "once" in request.query;
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });
    const sent = new Set<string>();
    for (const event of await campaigns.listEvents(id)) {
      sent.add(event.id);
      reply.raw.write(`event: campaign\ndata: ${JSON.stringify(event)}\n\n`);
    }
    reply.raw.write(`event: health\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    if (once) {
      reply.raw.end();
      return;
    }
    const unsubscribe = eventBus.subscribe(id, (event) => {
      sent.add(event.id);
      reply.raw.write(`event: campaign\ndata: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => {
      reply.raw.write(`event: heartbeat\ndata: ${JSON.stringify({ ok: true, time: new Date().toISOString() })}\n\n`);
    }, 15_000);
    const poll = setInterval(async () => {
      try {
        for (const event of await campaigns.listEvents(id)) {
          if (!sent.has(event.id)) {
            sent.add(event.id);
            reply.raw.write(`event: campaign\ndata: ${JSON.stringify(event)}\n\n`);
          }
        }
      } catch (error) {
        reply.raw.write(`event: error\ndata: ${JSON.stringify({ message: error instanceof Error ? error.message : "poll failed" })}\n\n`);
      }
    }, 3_000);
    request.raw.on("close", () => {
      clearInterval(heartbeat);
      clearInterval(poll);
      unsubscribe();
    });
  });

  return app;
}
