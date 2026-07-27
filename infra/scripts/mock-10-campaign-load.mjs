#!/usr/bin/env node

import { performance } from "node:perf_hooks";

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const arg = process.argv[index];
  if (!arg.startsWith("--")) {
    continue;
  }
  const [key, inlineValue] = arg.slice(2).split("=", 2);
  if (inlineValue !== undefined) {
    args.set(key, inlineValue);
  } else {
    args.set(key, process.argv[index + 1]?.startsWith("--") ? "true" : process.argv[++index] ?? "true");
  }
}

const campaignCount = Number.parseInt(args.get("campaigns") ?? "10", 10);
const concurrency = Number.parseInt(args.get("concurrency") ?? "10", 10);
const targetUrl = args.get("target-url");
const timeoutMs = Number.parseInt(args.get("timeout-ms") ?? "1500", 10);

if (!Number.isInteger(campaignCount) || campaignCount < 1) {
  throw new Error("--campaigns must be a positive integer");
}

if (!Number.isInteger(concurrency) || concurrency < 1) {
  throw new Error("--concurrency must be a positive integer");
}

const stages = ["research", "patterns", "scripts", "media", "render", "publish_gate"];

function buildCampaign(index) {
  return {
    externalId: `phase6-load-${String(index + 1).padStart(2, "0")}`,
    product: {
      name: `Mock SKU ${index + 1}`,
      niche: index % 2 === 0 ? "desk accessories" : "kitchen organizers",
      substantiated_claims: [
        "Made from BPA-free materials",
        "Includes a 30-day return window",
        "Ships with a printed setup guide",
      ],
    },
    corpus: Array.from({ length: 10 }, (_, videoIndex) => ({
      creator: `creator-${videoIndex % 5}`,
      transcript: `Mock reference transcript ${videoIndex + 1} for structural analysis only.`,
    })),
    publish: {
      aigc_label: true,
      post_type: "branded_content",
      caption: "AI-generated product demo #AIGC",
    },
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runMockPipeline(campaign) {
  const started = performance.now();
  const stageResults = [];

  for (const stage of stages) {
    const stageStarted = performance.now();
    await sleep(15 + Math.floor(Math.random() * 20));
    stageResults.push({
      stage,
      status: "ok",
      duration_ms: Math.round(performance.now() - stageStarted),
    });
  }

  return {
    id: campaign.externalId,
    status: "passed",
    provider_spend: 0,
    duration_ms: Math.round(performance.now() - started),
    stages: stageResults,
  };
}

async function runHttpPipeline(campaign) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();

  try {
    const response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-phase6-load-test": "mocked-no-provider-spend",
      },
      body: JSON.stringify(campaign),
      signal: controller.signal,
    });

    return {
      id: campaign.externalId,
      status: response.ok ? "passed" : "failed",
      http_status: response.status,
      provider_spend: 0,
      duration_ms: Math.round(performance.now() - started),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      try {
        results[currentIndex] = await mapper(items[currentIndex], currentIndex);
      } catch (error) {
        results[currentIndex] = {
          id: items[currentIndex].externalId,
          status: "failed",
          provider_spend: 0,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const started = performance.now();
const campaigns = Array.from({ length: campaignCount }, (_, index) => buildCampaign(index));
const results = await mapLimit(campaigns, concurrency, targetUrl ? runHttpPipeline : runMockPipeline);
const failed = results.filter((result) => result.status !== "passed");
const totalDurationMs = Math.round(performance.now() - started);

const summary = {
  mode: targetUrl ? "http" : "mock",
  target_url: targetUrl ?? null,
  campaigns: campaignCount,
  concurrency,
  passed: campaignCount - failed.length,
  failed: failed.length,
  provider_spend: results.reduce((sum, result) => sum + result.provider_spend, 0),
  total_duration_ms: totalDurationMs,
  p95_duration_ms: results
    .map((result) => result.duration_ms ?? 0)
    .sort((left, right) => left - right)[Math.max(0, Math.ceil(results.length * 0.95) - 1)],
  results,
};

console.log(JSON.stringify(summary, null, 2));

if (failed.length > 0) {
  process.exitCode = 1;
}
