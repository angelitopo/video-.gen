import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

export type ServiceFetch = typeof fetch;

type ServiceName = "analytics" | "llm" | "media" | "publish";

const serviceUrls: Record<ServiceName, string> = {
  analytics: process.env.ANALYTICS_SERVICE_URL ?? "http://analytics-service:8081",
  llm: process.env.LLM_SERVICE_URL ?? "http://llm-service:8082",
  media: process.env.MEDIA_SERVICE_URL ?? "http://media-service:8083",
  publish: process.env.PUBLISH_SERVICE_URL ?? "http://publish-service:8084"
};

function queryString(query: unknown) {
  const params = new URLSearchParams();
  if (query && typeof query === "object") {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) params.set(key, String(value));
    }
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

async function forward(
  serviceFetch: ServiceFetch,
  service: ServiceName,
  path: string,
  request: FastifyRequest,
  reply: FastifyReply
) {
  const method = request.method;
  const url = `${serviceUrls[service]}${path}${method === "GET" ? queryString(request.query) : ""}`;
  const response = await serviceFetch(url, {
    method,
    headers: {
      "content-type": "application/json",
      "x-internal-api-key": process.env.INTERNAL_API_KEY ?? ""
    },
    body: method === "GET" ? undefined : JSON.stringify(request.body ?? {})
  });
  const text = await response.text();
  reply.code(response.status);
  reply.header("content-type", response.headers.get("content-type") ?? "application/json");
  return text ? JSON.parse(text) : null;
}

export function registerServiceProxyRoutes(app: FastifyInstance, serviceFetch: ServiceFetch = fetch) {
  app.get("/api/analytics/niches", (request, reply) => forward(serviceFetch, "analytics", "/niches", request, reply));
  app.get("/api/analytics/products", (request, reply) => forward(serviceFetch, "analytics", "/products", request, reply));
  app.get("/api/analytics/products/:id", (request, reply) => forward(serviceFetch, "analytics", `/products/${(request.params as { id: string }).id}`, request, reply));
  app.post("/api/analytics/corpus", (request, reply) => forward(serviceFetch, "analytics", "/corpus", request, reply));

  app.post("/api/llm/patterns/extract", (request, reply) => forward(serviceFetch, "llm", "/patterns/extract", request, reply));
  app.post("/api/llm/scripts/generate", (request, reply) => forward(serviceFetch, "llm", "/scripts/generate", request, reply));
  app.post("/api/llm/personas/generate", (request, reply) => forward(serviceFetch, "llm", "/personas/generate", request, reply));
  app.post("/api/llm/scenes/breakdown", (request, reply) => forward(serviceFetch, "llm", "/scenes/breakdown", request, reply));
  app.post("/api/llm/lint/script", (request, reply) => forward(serviceFetch, "llm", "/lint/script", request, reply));

  app.post("/api/media/images/generate-actor", (request, reply) => forward(serviceFetch, "media", "/images/generate-actor", request, reply));
  app.post("/api/media/videos/generate", (request, reply) => forward(serviceFetch, "media", "/videos/generate", request, reply));

  app.post("/api/publish/caption", (request, reply) => forward(serviceFetch, "publish", "/caption", request, reply));
  app.post("/api/publish/publications/:id/gate", (request, reply) => forward(serviceFetch, "publish", `/publications/${(request.params as { id: string }).id}/gate`, request, reply));
  app.post("/api/publish/publications/:id/schedule", (request, reply) => forward(serviceFetch, "publish", `/publications/${(request.params as { id: string }).id}/schedule`, request, reply));
}
