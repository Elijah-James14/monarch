import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasPublicSupabaseEnv } from "@/lib/config/env";
import {
  parseOverviewSearchParams,
  type RawSearchParams,
} from "@/lib/dashboard/overview-params";
import { fetchDatasetContext } from "@/lib/db/queries/reporting";
import { getProfitAndLossReport } from "@/lib/finance/pnl";
import { buildPnlCsvExport, buildPnlXlsxExport } from "@/lib/reports/pnl-export";

const ExportFormatSchema = z.enum(["csv", "xlsx"]);

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const formatParsed = ExportFormatSchema.safeParse(sp.get("format") ?? "csv");
  if (!formatParsed.success) {
    return NextResponse.json(
      { error: "Invalid export format. Expected 'csv' or 'xlsx'." },
      { status: 400 }
    );
  }

  if (!hasPublicSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase public environment variables are not configured." },
      { status: 503 }
    );
  }

  const rawParams: RawSearchParams = {};
  sp.forEach((value, key) => {
    rawParams[key] = value;
  });

  try {
    const context = await fetchDatasetContext();
    const params = parseOverviewSearchParams(rawParams, {
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
    });

    const report = await getProfitAndLossReport({
      preset: params.preset,
      startDate: params.startDate,
      endDate: params.endDate,
      granularity: params.granularity,
      compareMode: params.compareMode,
      context,
    });

    if (formatParsed.data === "xlsx") {
      const { filename, mimeType, buffer } = buildPnlXlsxExport(report);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": mimeType,
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { filename, mimeType, content } = buildPnlCsvExport(report);
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to generate P&L financial export.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
