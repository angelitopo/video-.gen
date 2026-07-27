import type { NextRequest } from "next/server";
import { proxyGatewayRequest } from "../_proxy";

export async function GET(request: NextRequest) {
  return proxyGatewayRequest(request, "/api/campaigns");
}

export async function POST(request: NextRequest) {
  return proxyGatewayRequest(request, "/api/campaigns");
}
