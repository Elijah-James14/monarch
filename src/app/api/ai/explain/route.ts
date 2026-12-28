import type { NextRequest } from "next/server";
import { handleAiApiRequest } from "@/lib/ai/api-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  return handleAiApiRequest(request, "explain_metric");
}
