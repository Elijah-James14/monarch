import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasPublicSupabaseEnv } from "@/lib/config/env";
import { getVariantMovementLedger } from "@/lib/finance/inventory";

const QuerySchema = z.object({
  variantId: z.string().uuid("A valid variant UUID is required."),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});

export async function GET(request: NextRequest) {
  if (!hasPublicSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase public environment variables are not configured." },
      { status: 503 }
    );
  }

  const parsed = QuerySchema.safeParse({
    variantId: request.nextUrl.searchParams.get("variantId"),
    limit: request.nextUrl.searchParams.get("limit") ?? 50,
    offset: request.nextUrl.searchParams.get("offset") ?? 0,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid movement query parameters." },
      { status: 400 }
    );
  }

  try {
    const ledger = await getVariantMovementLedger(parsed.data);
    return NextResponse.json(ledger, { status: 200 });
  } catch (err) {
    console.error("Failed to fetch variant movement ledger:", err);
    return NextResponse.json(
      { error: "Unable to retrieve variant movement history right now." },
      { status: 500 }
    );
  }
}
