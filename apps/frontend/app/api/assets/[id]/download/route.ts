import type { NextRequest } from "next/server";
import { proxyGatewayRequest } from "../../../_proxy";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return proxyGatewayRequest(request, `/api/assets/${id}/download`);
}
