export interface VideoProvider {
  name: "higgsfield" | "seedance";
  textToVideo(req: {
    prompt: string;
    durationSec: number;
    aspectRatio: "9:16";
    seed?: number;
    webhookUrl: string;
  }): Promise<{ providerJobId: string }>;
  waitForResult?(providerJobId: string, options?: {
    pollIntervalMs?: number;
    timeoutMs?: number;
  }): Promise<{
    providerJobId: string;
    status: "completed" | "failed";
    resultUrls?: { raw?: string; min?: string };
    error?: string;
  }>;
  imageAudioToVideo?(req: {
    imageUrl: string;
    audioUrl: string;
    prompt: string;
    durationSec: number;
    webhookUrl: string;
  }): Promise<{ providerJobId: string }>;
  parseWebhook(headers: Record<string, string>, body: unknown): {
    providerJobId: string;
    status: "completed" | "failed";
    resultUrls?: { raw?: string; min?: string };
    error?: string;
  };
}

export interface ImageProvider {
  name: "higgsfield_soul" | "fal_flux";
  generate(req: { prompt: string; refImageUrl?: string; n: number }): Promise<{ urls: string[] }>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type HiggsfieldSubscribeOptions = {
  input: Record<string, unknown>;
  withPolling?: boolean;
  webhook?: { url: string; secret?: string };
};

export type HiggsfieldClient = {
  subscribe(endpoint: string, options: HiggsfieldSubscribeOptions): Promise<unknown>;
};

type FalProviderOptions = {
  falKey?: string;
  fetchImpl?: FetchLike;
  endpoint?: string;
};

type HiggsfieldProviderOptions = {
  credentials?: string;
  client?: HiggsfieldClient;
  fetchImpl?: FetchLike;
  endpoint?: string;
  webhookSecret?: string;
};

type NormalizedWebhookResult = ReturnType<VideoProvider["parseWebhook"]>;
type FalRequestUrls = {
  statusUrl?: string;
  responseUrl?: string;
};

const FAL_QUEUE_BASE_URL = "https://queue.fal.run";
const DEFAULT_FAL_SEEDANCE_ENDPOINT = "fal-ai/bytedance/seedance/v1/lite/text-to-video";
const DEFAULT_FAL_FLUX_ENDPOINT = "fal-ai/flux/schnell";
const HIGGSFIELD_BASE_URL = "https://platform.higgsfield.ai";
const DEFAULT_HIGGSFIELD_TEXT_TO_VIDEO_ENDPOINT = "/v1/text2video/higgsfield";
const DEFAULT_HIGGSFIELD_IMAGE_TO_VIDEO_ENDPOINT = "/v1/image2video/dop";
const DEFAULT_HIGGSFIELD_SOUL_ENDPOINT = "flux-pro/kontext/max/text-to-image";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

const requireNonEmpty = (value: string | undefined, name: string): string => {
  if (!value?.trim()) {
    throw new Error(`${name} is required`);
  }
  return value.trim();
};

const slug = (input: string): string =>
  input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "media";

const positiveCount = (n: number): number => Math.max(1, Math.floor(n));

const jsonPost = async (fetchImpl: FetchLike, url: string, headers: HeadersInit, body: unknown): Promise<unknown> => {
  const response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`Provider request failed with ${response.status}`);
  }

  return response.json() as Promise<unknown>;
};

const firstImageUrl = (payload: unknown): string | undefined => {
  if (!isRecord(payload) || !Array.isArray(payload.images)) {
    return undefined;
  }
  const image = payload.images.find(isRecord);
  return image ? asString(image.url) : undefined;
};

const imageUrls = (payload: unknown): string[] => {
  if (!isRecord(payload) || !Array.isArray(payload.images)) {
    return [];
  }
  return payload.images.flatMap((image) => (isRecord(image) && typeof image.url === "string" ? [image.url] : []));
};

const videoUrl = (payload: unknown): string | undefined => {
  if (!isRecord(payload)) {
    return undefined;
  }
  if (isRecord(payload.video)) {
    return asString(payload.video.url);
  }
  if (Array.isArray(payload.videos)) {
    const video = payload.videos.find(isRecord);
    return video ? asString(video.url) : undefined;
  }
  return undefined;
};

const rawResultUrls = (payload: unknown): { raw?: string; min?: string } | undefined => {
  if (!isRecord(payload)) {
    return undefined;
  }

  const resultContainer = isRecord(payload.results) ? payload.results : payload;
  const raw = isRecord(resultContainer.raw) ? asString(resultContainer.raw.url) : undefined;
  const min = isRecord(resultContainer.min) ? asString(resultContainer.min.url) : undefined;
  const directRaw = raw ?? videoUrl(resultContainer) ?? firstImageUrl(resultContainer);

  if (!directRaw && !min) {
    return undefined;
  }
  return { raw: directRaw, min };
};

const providerJobIdFrom = (payload: unknown): string => {
  if (!isRecord(payload)) {
    return "unknown";
  }
  return asString(payload.request_id) ?? asString(payload.providerJobId) ?? asString(payload.id) ?? "unknown";
};

export function parseFalQueueStatus(body: unknown): { providerJobId: string; status: "queued" | "running" | "completed" | "failed" } {
  if (!isRecord(body)) {
    throw new Error("Invalid fal queue status response");
  }

  const status = asString(body.status);
  const normalized =
    status === "COMPLETED" || status === "OK"
      ? "completed"
      : status === "IN_PROGRESS"
        ? "running"
        : status === "ERROR" || status === "FAILED"
          ? "failed"
          : "queued";

  return { providerJobId: providerJobIdFrom(body), status: normalized };
}

const parseFalWebhook = (body: unknown): NormalizedWebhookResult => {
  if (!isRecord(body)) {
    return { providerJobId: "unknown", status: "failed", error: "Invalid fal webhook payload" };
  }

  const status = asString(body.status);
  const payload = isRecord(body.payload) ? body.payload : body;
  const error = asString(body.error) ?? (isRecord(payload) ? asString(payload.error) : undefined);
  const resultUrls = rawResultUrls(payload);

  return {
    providerJobId: providerJobIdFrom(body),
    status: status === "ERROR" || status === "FAILED" ? "failed" : "completed",
    ...(resultUrls ? { resultUrls } : {}),
    ...(error ? { error } : {})
  };
};

const parseHiggsfieldWebhook = (body: unknown): NormalizedWebhookResult => {
  if (!isRecord(body)) {
    return { providerJobId: "unknown", status: "failed", error: "Invalid Higgsfield webhook payload" };
  }

  const status = asString(body.status);
  const failed = status === "failed" || status === "nsfw" || status === "error";
  const resultUrls = rawResultUrls(body);
  const error = asString(body.error);

  return {
    providerJobId: providerJobIdFrom(body),
    status: failed ? "failed" : "completed",
    ...(resultUrls ? { resultUrls } : {}),
    ...(error ? { error } : {})
  };
};

const providerJobIdFromSubmit = (body: unknown, providerName: string): string => {
  const providerJobId = providerJobIdFrom(body);
  if (providerJobId === "unknown") {
    throw new Error(`${providerName} response did not include a request id`);
  }
  return providerJobId;
};

const falRequestUrlsFromSubmit = (body: unknown): FalRequestUrls => {
  if (!isRecord(body)) return {};
  return {
    statusUrl: asString(body.status_url),
    responseUrl: asString(body.response_url)
  };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function jsonGet(fetchImpl: FetchLike, url: string, headers: HeadersInit): Promise<unknown> {
  const response = await fetchImpl(url, { headers });
  if (!response.ok) {
    throw new Error(`Provider request failed with ${response.status}`);
  }
  return response.json() as Promise<unknown>;
}

export function createFalSeedanceVideoProvider(options: FalProviderOptions): VideoProvider {
  const falKey = requireNonEmpty(options.falKey, "FAL_KEY");
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = options.endpoint ?? DEFAULT_FAL_SEEDANCE_ENDPOINT;
  const requestUrlsById = new Map<string, FalRequestUrls>();

  return {
    name: "seedance",
    async textToVideo(req) {
      const body = await jsonPost(
        fetchImpl,
        `${FAL_QUEUE_BASE_URL}/${endpoint}`,
        {
          Authorization: `Key ${falKey}`,
          "Content-Type": "application/json"
        },
        {
          prompt: req.prompt,
          duration: req.durationSec,
          aspect_ratio: req.aspectRatio,
          ...(req.seed === undefined ? {} : { seed: req.seed }),
          webhook_url: req.webhookUrl
        }
      );

      const providerJobId = providerJobIdFromSubmit(body, "fal");
      requestUrlsById.set(providerJobId, falRequestUrlsFromSubmit(body));
      return { providerJobId };
    },
    async waitForResult(providerJobId, options = {}) {
      const startedAt = Date.now();
      const timeoutMs = options.timeoutMs ?? 15 * 60_000;
      const pollIntervalMs = options.pollIntervalMs ?? 5_000;
      const headers = { Authorization: `Key ${falKey}` };
      const requestUrls = requestUrlsById.get(providerJobId);

      while (Date.now() - startedAt < timeoutMs) {
        const statusBody = await jsonGet(
          fetchImpl,
          requestUrls?.statusUrl ?? `${FAL_QUEUE_BASE_URL}/${endpoint}/requests/${providerJobId}/status`,
          headers
        );
        const status = parseFalQueueStatus(statusBody);
        if (status.status === "failed") {
          return { providerJobId, status: "failed", error: "fal queue job failed" };
        }
        if (status.status === "completed") {
          const responseUrl = isRecord(statusBody) ? asString(statusBody.response_url) : undefined;
          const resultBody = await jsonGet(
            fetchImpl,
            requestUrls?.responseUrl ?? responseUrl ?? `${FAL_QUEUE_BASE_URL}/${endpoint}/requests/${providerJobId}/response`,
            headers
          );
          const resultUrls = rawResultUrls(isRecord(resultBody) && isRecord(resultBody.payload) ? resultBody.payload : resultBody);
          if (!resultUrls?.raw) {
            return { providerJobId, status: "failed", error: "fal result did not include a raw video url" };
          }
          return { providerJobId, status: "completed", resultUrls };
        }
        await sleep(pollIntervalMs);
      }
      return { providerJobId, status: "failed", error: "fal queue polling timed out" };
    },
    parseWebhook(_headers, body) {
      return parseFalWebhook(body);
    }
  };
}

export function createFalFluxImageProvider(options: FalProviderOptions): ImageProvider {
  const falKey = requireNonEmpty(options.falKey, "FAL_KEY");
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = options.endpoint ?? DEFAULT_FAL_FLUX_ENDPOINT;

  return {
    name: "fal_flux",
    async generate(req) {
      const body = await jsonPost(
        fetchImpl,
        `${FAL_QUEUE_BASE_URL}/${endpoint}`,
        {
          Authorization: `Key ${falKey}`,
          "Content-Type": "application/json"
        },
        {
          prompt: req.prompt,
          num_images: positiveCount(req.n),
          ...(req.refImageUrl ? { image_url: req.refImageUrl } : {})
        }
      );

      const urls = imageUrls(isRecord(body) && isRecord(body.payload) ? body.payload : body);
      return { urls };
    }
  };
}

const createHiggsfieldHttpClient = (credentials: string, fetchImpl: FetchLike): HiggsfieldClient => {
  const [key, secret] = credentials.split(":", 2);

  return {
    async subscribe(endpoint, options) {
      const normalizedEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
      const url = new URL(`${HIGGSFIELD_BASE_URL}${normalizedEndpoint}`);
      if (options.webhook?.url) {
        url.searchParams.set("hf_webhook", options.webhook.url);
      }

      return jsonPost(
        fetchImpl,
        url.toString(),
        {
          "Content-Type": "application/json",
          "x-hf-api-key": key ?? credentials,
          ...(secret ? { "x-hf-secret": secret } : {}),
          ...(options.webhook?.secret ? { "x-hf-webhook-secret": options.webhook.secret } : {})
        },
        options.input
      );
    }
  };
};

export function createHiggsfieldVideoProvider(options: HiggsfieldProviderOptions): VideoProvider {
  const credentials = requireNonEmpty(options.credentials, "HF_CREDENTIALS");
  const client = options.client ?? createHiggsfieldHttpClient(credentials, options.fetchImpl ?? fetch);
  const endpoint = options.endpoint ?? DEFAULT_HIGGSFIELD_TEXT_TO_VIDEO_ENDPOINT;

  return {
    name: "higgsfield",
    async textToVideo(req) {
      const body = await client.subscribe(endpoint, {
        input: {
          prompt: req.prompt,
          duration: req.durationSec,
          aspect_ratio: req.aspectRatio,
          ...(req.seed === undefined ? {} : { seed: req.seed })
        },
        withPolling: false,
        webhook: { url: req.webhookUrl, ...(options.webhookSecret ? { secret: options.webhookSecret } : {}) }
      });

      return { providerJobId: providerJobIdFromSubmit(body, "Higgsfield") };
    },
    async imageAudioToVideo(req) {
      const body = await client.subscribe(DEFAULT_HIGGSFIELD_IMAGE_TO_VIDEO_ENDPOINT, {
        input: {
          model: "dop-turbo",
          prompt: req.prompt,
          duration: req.durationSec,
          input_images: [{ type: "image_url", image_url: req.imageUrl }],
          audio_url: req.audioUrl
        },
        withPolling: false,
        webhook: { url: req.webhookUrl, ...(options.webhookSecret ? { secret: options.webhookSecret } : {}) }
      });

      return { providerJobId: providerJobIdFromSubmit(body, "Higgsfield") };
    },
    parseWebhook(_headers, body) {
      return parseHiggsfieldWebhook(body);
    }
  };
}

export function createHiggsfieldImageProvider(options: HiggsfieldProviderOptions): ImageProvider {
  const credentials = requireNonEmpty(options.credentials, "HF_CREDENTIALS");
  const client = options.client ?? createHiggsfieldHttpClient(credentials, options.fetchImpl ?? fetch);
  const endpoint = options.endpoint ?? DEFAULT_HIGGSFIELD_SOUL_ENDPOINT;

  return {
    name: "higgsfield_soul",
    async generate(req) {
      const body = await client.subscribe(endpoint, {
        input: {
          prompt: req.prompt,
          aspect_ratio: "9:16",
          n: positiveCount(req.n),
          ...(req.refImageUrl ? { image_url: req.refImageUrl } : {})
        },
        withPolling: false
      });

      return { urls: imageUrls(body) };
    }
  };
}

export function createDefaultImageProvider(env: NodeJS.ProcessEnv = process.env): ImageProvider {
  if (env.IMAGE_PROVIDER === "higgsfield_soul" && env.HF_CREDENTIALS?.trim()) {
    return createHiggsfieldImageProvider({ credentials: env.HF_CREDENTIALS });
  }
  if (env.IMAGE_PROVIDER === "fal_flux" && env.FAL_KEY?.trim()) {
    return createFalFluxImageProvider({ falKey: env.FAL_KEY });
  }

  return {
    name: env.IMAGE_PROVIDER === "higgsfield_soul" ? "higgsfield_soul" : "fal_flux",
    async generate(req) {
      const base = slug(req.prompt);
      return {
        urls: Array.from({ length: positiveCount(req.n) }, (_, index) => `mock://${this.name}/${base}/${index + 1}.png`)
      };
    }
  };
}

export function createDefaultVideoProvider(env: NodeJS.ProcessEnv = process.env): VideoProvider {
  if (env.VIDEO_PROVIDER === "higgsfield" && env.HF_CREDENTIALS?.trim()) {
    return createHiggsfieldVideoProvider({
      credentials: env.HF_CREDENTIALS,
      webhookSecret: env.MEDIA_WEBHOOK_SECRET
    });
  }
  if (env.VIDEO_PROVIDER === "seedance" && env.FAL_KEY?.trim()) {
    return createFalSeedanceVideoProvider({ falKey: env.FAL_KEY });
  }

  const name = env.VIDEO_PROVIDER === "higgsfield" ? "higgsfield" : "seedance";
  return {
    name,
    async textToVideo(req) {
      const seed = req.seed === undefined ? "auto" : String(req.seed);
      return { providerJobId: `mock-${this.name}-${slug(req.prompt)}-${req.durationSec}s-${seed}` };
    },
    async waitForResult(providerJobId) {
      return {
        providerJobId,
        status: "completed",
        resultUrls: { raw: `mock://${providerJobId}/video.mp4` }
      };
    },
    parseWebhook(_headers, body) {
      if (!isRecord(body)) {
        return { providerJobId: "unknown", status: "failed", error: "Invalid mock webhook payload" };
      }
      const resultUrls = isRecord(body.resultUrls)
        ? { raw: asString(body.resultUrls.raw), min: asString(body.resultUrls.min) }
        : undefined;
      return {
        providerJobId: providerJobIdFrom(body),
        status: body.status === "failed" ? "failed" : "completed",
        ...(resultUrls ? { resultUrls } : {}),
        ...(typeof body.error === "string" ? { error: body.error } : {})
      };
    }
  };
}
