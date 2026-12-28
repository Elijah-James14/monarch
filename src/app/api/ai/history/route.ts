import { NextResponse, type NextRequest } from "next/server";
import type { AnalystHistoryApiResponse } from "@/lib/analyst/analyst-contract";
import { loadPersistedWorkspaceThreads } from "@/lib/ai/conversation-store";
import { redactSensitiveText } from "@/lib/ai/sanitize";
import {
  MONARCH_AI_SESSION_COOKIE,
  lookupExistingServerSession,
} from "@/lib/ai/session";
import { hasSessionSigningSecret, hasSupabaseRestKeys } from "@/lib/config/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
} as const;

function emptyHistoryResponse(
  sessionActive: boolean,
  serverTurnCount = 0
): AnalystHistoryApiResponse {
  return {
    status: "empty",
    sessionActive,
    threads: [],
    serverTurnCount,
  };
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const rawCookie = request.cookies.get(MONARCH_AI_SESSION_COOKIE)?.value ?? null;

  if (!rawCookie || !hasSessionSigningSecret() || !hasSupabaseRestKeys()) {
    return NextResponse.json(emptyHistoryResponse(false, 0), {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  }

  try {
    const verifiedSession = await lookupExistingServerSession({
      rawCookieValue: rawCookie,
    });

    if (!verifiedSession) {
      return NextResponse.json(emptyHistoryResponse(false, 0), {
        status: 200,
        headers: NO_STORE_HEADERS,
      });
    }

    const loaded = await loadPersistedWorkspaceThreads({
      sessionId: verifiedSession.sessionId,
      serverTurnCount: verifiedSession.turnCount,
    });

    const payload: AnalystHistoryApiResponse = {
      status: loaded.threads.length > 0 ? "ready" : "empty",
      sessionActive: true,
      threads: loaded.threads,
      serverTurnCount: loaded.serverTurnCount,
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    const safeMsg =
      err instanceof Error
        ? redactSensitiveText(err.message)
        : "Unexpected server error";
    console.error("MONARCH AI history route failure:", safeMsg);

    return NextResponse.json(emptyHistoryResponse(false, 0), {
      status: 500,
      headers: NO_STORE_HEADERS,
    });
  }
}
