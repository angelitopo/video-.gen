import { createHmac, timingSafeEqual, scryptSync, randomBytes } from "node:crypto";

export type AuthEnv = {
  OWNER_EMAIL?: string;
  OWNER_PASSWORD_HASH?: string;
  SESSION_SECRET?: string;
};

export function createPasswordHash(password: string, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, encodedHash: string) {
  const [salt, expectedHash] = encodedHash.split(":");
  if (!salt || !expectedHash) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createSessionToken(email: string, secret: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ email, iat: now })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifySessionToken(token: string, secret: string) {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return undefined;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const actualSignature = Buffer.from(signature);
  const expectedSignature = Buffer.from(expected);
  if (actualSignature.length !== expectedSignature.length) return undefined;
  if (!timingSafeEqual(actualSignature, expectedSignature)) return undefined;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email: string; iat: number };
  } catch {
    return undefined;
  }
}

export function resolveAuthConfig(env: AuthEnv = process.env) {
  return {
    ownerEmail: env.OWNER_EMAIL ?? "owner@adforge.local",
    passwordHash: env.OWNER_PASSWORD_HASH,
    sessionSecret: env.SESSION_SECRET
  };
}
