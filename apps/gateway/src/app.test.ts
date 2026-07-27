import { describe, expect, it } from "vitest";
import { buildGatewayApp } from "./app.js";
import { createPasswordHash } from "./auth.js";

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

describe("gateway", () => {
  it("returns health", async () => {
    const app = await buildGatewayApp();
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true, service: "gateway" });
    await app.close();
  });

  it("validates campaign creation requests", async () => {
    const app = await buildGatewayApp();
    const response = await app.inject({ method: "POST", url: "/api/campaigns", payload: {} });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "INVALID_CAMPAIGN" });
    await app.close();
  });

  it("persists created campaigns and returns detail plus events", async () => {
    const launches: Array<{ campaignId: string; corpusIds: string[] }> = [];
    const app = await buildGatewayApp({
      pipelineLauncher: {
        async launch(input) {
          launches.push(input);
        },
        async close() {
          return undefined;
        }
      }
    });
    const create = await app.inject({
      method: "POST",
      url: "/api/campaigns",
      payload: {
        product: {
          title: "Desk Lamp",
          niche: "workspace",
          country: "US",
          substantiatedClaims: [{ claim: "Has three brightness modes", evidenceNote: "Manufacturer listing." }]
        },
        corpus: Array.from({ length: 5 }, (_, index) => ({
          sourceUrl: `https://example.com/video-${index + 1}`,
          creatorRef: `creator-${index + 1}`
        })),
        config: { videoProvider: "higgsfield", imageProvider: "higgsfield_soul", sttProvider: "whisper" }
      }
    });
    expect(create.statusCode).toBe(201);
    const created = create.json();
    expect(created).toMatchObject({ productTitle: "Desk Lamp", status: "draft" });

    const list = await app.inject({ method: "GET", url: "/api/campaigns" });
    expect(list.json().items.some((item: { id: string }) => item.id === created.id)).toBe(true);

    const detail = await app.inject({ method: "GET", url: `/api/campaigns/${created.id}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().events[0]).toMatchObject({ service: "Gateway", action: "Campaign created" });

    const launch = await app.inject({
      method: "POST",
      url: `/api/campaigns/${created.id}/launch`,
      payload: { corpusIds: ["creator-1", "creator-2"] }
    });
    expect(launch.statusCode).toBe(202);
    expect(launch.json().campaign.status).toBe("ingesting");
    expect(launches).toEqual([{ campaignId: created.id, corpusIds: ["creator-1", "creator-2"] }]);

    const events = await app.inject({ method: "GET", url: `/api/campaigns/${created.id}/events?once=1` });
    expect(events.statusCode).toBe(200);
    expect(events.body).toContain("event: campaign");
    await app.close();
  });

  it("returns owner credential setup metadata without secret values", async () => {
    const app = await buildGatewayApp();
    const response = await app.inject({ method: "GET", url: "/api/settings/credentials" });
    expect(response.statusCode).toBe(200);
    expect(response.json().groups[0].credentials[0]).toMatchObject({
      id: "anthropic",
      status: expect.stringMatching(/configured|missing/)
    });
    expect(JSON.stringify(response.json())).not.toContain("sk-ant-secret");
    await app.close();
  });

  it("logs in with configured owner hash and sets an http-only session cookie", async () => {
    const previousHash = process.env.OWNER_PASSWORD_HASH;
    const previousEmail = process.env.OWNER_EMAIL;
    const previousSecret = process.env.SESSION_SECRET;
    const previousCookieSecure = process.env.COOKIE_SECURE;
    const previousAppUrl = process.env.APP_URL;
    process.env.OWNER_EMAIL = "owner@example.com";
    process.env.OWNER_PASSWORD_HASH = createPasswordHash("correct-password", "fixed-salt");
    process.env.SESSION_SECRET = "test-session-secret";
    process.env.APP_URL = "http://79.99.40.62";
    delete process.env.COOKIE_SECURE;

    const app = await buildGatewayApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "owner@example.com", password: "correct-password" }
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["set-cookie"]).toContain("HttpOnly");
    expect(response.headers["set-cookie"]).not.toContain("Secure");

    const cookie = String(response.headers["set-cookie"]).split(";")[0];
    const session = await app.inject({ method: "GET", url: "/api/auth/session", headers: { cookie } });
    expect(session.json()).toMatchObject({ authenticated: true, email: "owner@example.com" });

    const logout = await app.inject({ method: "POST", url: "/api/auth/logout" });
    expect(logout.headers["set-cookie"]).toContain("adforge_session=");

    restoreEnv("OWNER_PASSWORD_HASH", previousHash);
    restoreEnv("OWNER_EMAIL", previousEmail);
    restoreEnv("SESSION_SECRET", previousSecret);
    restoreEnv("COOKIE_SECURE", previousCookieSecure);
    restoreEnv("APP_URL", previousAppUrl);
    await app.close();
  });

  it("marks owner session cookies secure for https app urls", async () => {
    const previousHash = process.env.OWNER_PASSWORD_HASH;
    const previousEmail = process.env.OWNER_EMAIL;
    const previousSecret = process.env.SESSION_SECRET;
    const previousCookieSecure = process.env.COOKIE_SECURE;
    const previousAppUrl = process.env.APP_URL;
    process.env.OWNER_EMAIL = "owner@example.com";
    process.env.OWNER_PASSWORD_HASH = createPasswordHash("correct-password", "fixed-salt");
    process.env.SESSION_SECRET = "test-session-secret";
    process.env.APP_URL = "https://adforge.example.com";
    delete process.env.COOKIE_SECURE;

    const app = await buildGatewayApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "owner@example.com", password: "correct-password" }
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["set-cookie"]).toContain("Secure");

    restoreEnv("OWNER_PASSWORD_HASH", previousHash);
    restoreEnv("OWNER_EMAIL", previousEmail);
    restoreEnv("SESSION_SECRET", previousSecret);
    restoreEnv("COOKIE_SECURE", previousCookieSecure);
    restoreEnv("APP_URL", previousAppUrl);
    await app.close();
  });
});
