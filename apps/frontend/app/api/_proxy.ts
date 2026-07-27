import type { NextRequest } from "next/server";

function resolveGatewayBaseUrl() {
  const baseUrl = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? process.env.API_URL ?? "http://localhost:8080";
  return baseUrl.replace(/\/+$/, "");
}

function getSetCookies(headers: Headers) {
  const maybeHeaders = headers as Headers & { getSetCookie?: () => string[] };
  const cookies = maybeHeaders.getSetCookie?.() ?? [];
  if (cookies.length > 0) return cookies;
  const cookie = headers.get("set-cookie");
  return cookie ? [cookie] : [];
}

function buildForwardHeaders(request: NextRequest) {
  const headers = new Headers();
  for (const name of ["accept", "authorization", "content-type", "cookie", "range"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

export async function proxyGatewayRequest(request: NextRequest, path: string) {
  const target = new URL(path, resolveGatewayBaseUrl());
  target.search = request.nextUrl.search;
  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer();
  const upstream = await fetch(target, {
    method,
    headers: buildForwardHeaders(request),
    body: body && body.byteLength > 0 ? body : undefined,
    cache: "no-store",
    redirect: "manual"
  });

  const headers = new Headers();
  for (const name of ["accept-ranges", "cache-control", "content-disposition", "content-length", "content-range", "content-type"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  for (const cookie of getSetCookies(upstream.headers)) {
    headers.append("set-cookie", cookie);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers
  });
}
