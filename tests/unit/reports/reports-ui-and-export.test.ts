import zlib from "node:zlib";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import * as envMod from "../../../src/lib/config/env";
import { PnlStatementTable } from "../../../src/components/reports/pnl-statement-table";
import {
  ReportsCompositionSection,
  ReportsHeadlineStrip,
  ReportsVisualizationsSection,
} from "../../../src/components/reports/reports-composition-charts";
import { ReportsToolbar } from "../../../src/components/reports/reports-toolbar";
import { TaxAndVatDisclosures } from "../../../src/components/reports/tax-and-vat-disclosures";
import { parseOverviewSearchParams } from "../../../src/lib/dashboard/overview-params";
import type {
  DailyPnlDbRow,
  DatasetContextInfo,
} from "../../../src/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "../../../src/lib/db/queries/workspace-meta";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import { buildProfitAndLossFromData } from "../../../src/lib/finance/pnl";
import {
  composeReportsPayload,
  getFinancialReportsData,
} from "../../../src/lib/reports/get-reports-data";
import {
  buildPnlCsvExport,
  buildPnlXlsxExport,
} from "../../../src/lib/reports/pnl-export";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

const CTX: DatasetContextInfo = {
  businessName: "MONARCH MENSWEAR",
  currencyCode: "NGN",
  timezone: "Africa/Lagos",
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
  assumedFixedAssetsValue: "65000000.00",
  seedVersion: "monarch-v1-24m",
  taxProfiles: [...TAX_PROFILES],
};

const META: WorkspaceMetadata = {
  connected: true,
  businessName: CTX.businessName,
  currencyCode: CTX.currencyCode,
  timezone: CTX.timezone,
  earliestDate: CTX.earliestDate,
  asOfDate: CTX.asOfDate,
  seedVersion: CTX.seedVersion,
};

function makeDaily(report_date: string, overrides?: Partial<DailyPnlDbRow>): DailyPnlDbRow {
  return {
    report_date,
    order_count: 15,
    order_item_count: 24,
    refund_count: 1,
    gross_merchandise_ex_vat: "1200000.00",
    discounts_ex_vat: "50000.00",
    merchandise_refunds_ex_vat: "40000.00",
    gross_cogs: "520000.00",
    cogs_reversed_restocked: "15000.00",
    delivery_fee_ex_vat: "45000.00",
    delivery_fee_refund_ex_vat: "5000.00",
    payment_gateway_fee: "18000.00",
    payment_fee_reversed: "1000.00",
    opex_marketing: "110000.00",
    opex_fulfillment: "65000.00",
    opex_payroll: "95000.00",
    opex_rent: "25000.00",
    opex_software: "15000.00",
    opex_writeoff: "5000.00",
    other_non_operating_income: "10000.00",
    finance_costs: "12000.00",
    output_vat_collected: "93375.00",
    output_vat_reversed: "3375.00",
    recoverable_input_vat_inventory: "28000.00",
    recoverable_input_vat_expenses: "12000.00",
    non_recoverable_vat_costs: "4500.00",
    ...overrides,
  };
}

function unzipEntries(zipBuffer: Buffer): Map<string, string> {
  const result = new Map<string, string>();
  let offset = 0;

  while (offset + 4 <= zipBuffer.length) {
    const sig = zipBuffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) {
      break;
    }
    const compressionMethod = zipBuffer.readUInt16LE(offset + 8);
    const compressedSize = zipBuffer.readUInt32LE(offset + 18);
    const nameLen = zipBuffer.readUInt16LE(offset + 26);
    const extraLen = zipBuffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = zipBuffer.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const payload = zipBuffer.subarray(dataStart, dataStart + compressedSize);
    const inflated =
      compressionMethod === 8 ? zlib.inflateRawSync(payload) : payload;
    result.set(name, inflated.toString("utf8"));
    offset = dataStart + compressedSize;
  }

  return result;
}

describe("Financial Reports P&L, CSV/XLSX exports, and SSR views", () => {
  it("builds BOM-safe CSV and spec-valid uncompressed/deflated OOXML XLSX preserving exact P&L precision", () => {
    const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
    const period = resolveReportingPeriod({
      bounds,
      preset: "latest_month",
      granularity: "daily",
      compareMode: "pop",
    });

    const report = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [
        makeDaily("2026-10-15"),
        makeDaily("2026-11-10"),
        makeDaily("2026-11-28", {
          gross_merchandise_ex_vat: "300000.00",
          discounts_ex_vat: "0.00",
          merchandise_refunds_ex_vat: "350000.00",
        }),
      ],
    });

    const csv = buildPnlCsvExport(report);
    expect(csv.filename).toBe("monarch-pnl-2026-11-01-to-2026-11-30.csv");
    expect(csv.content.startsWith("\uFEFF")).toBe(true);
    expect(csv.content).toContain("Operating Profit (EBIT)");
    expect(csv.content).toContain(report.summary.operatingProfitEbit);
    expect(csv.content).toContain(report.summary.netProfitAfterTax);
    expect(csv.content).toContain("Illustrative Net VAT Position");
    expect(csv.content).toContain(report.summary.vatReconciliationMemo.illustrativeNetVatPosition);

    const xlsx = buildPnlXlsxExport(report);
    expect(xlsx.filename).toBe("monarch-pnl-2026-11-01-to-2026-11-30.xlsx");
    expect(xlsx.buffer.readUInt32LE(0)).toBe(0x04034b50); // ZIP PK\x03\x04 signature

    const entries = unzipEntries(xlsx.buffer);
    expect(Array.from(entries.keys())).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
      "xl/worksheets/sheet3.xml",
      "xl/worksheets/sheet4.xml",
    ]);

    const workbookXml = entries.get("xl/workbook.xml") ?? "";
    expect(workbookXml).toContain("P&amp;L Statement");
    expect(workbookXml).toContain("Tax Regimes");

    const sheet1Xml = entries.get("xl/worksheets/sheet1.xml") ?? "";
    expect(sheet1Xml).toContain(`<v>${report.summary.operatingProfitEbit}</v>`);
    expect(sheet1Xml).toContain(`<v>${report.summary.netProfitAfterTax}</v>`);

    const sheet4Xml = entries.get("xl/worksheets/sheet4.xml") ?? "";
    expect(sheet4Xml).toContain(
      `<v>${report.summary.vatReconciliationMemo.illustrativeNetVatPosition}</v>`
    );
  });

  it("composes OpEx breakdown and renders P&L statement, toolbar, and Nigerian tax/VAT disclosures cleanly", () => {
    const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
    const params = parseOverviewSearchParams({ preset: "latest_month", granularity: "daily" }, bounds);
    const period = resolveReportingPeriod({
      bounds,
      preset: params.preset,
      granularity: params.granularity,
      compareMode: params.compareMode,
    });

    const report = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [makeDaily("2026-10-15"), makeDaily("2026-11-15")],
    });

    const payload = composeReportsPayload({
      metadata: META,
      params,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
      report,
    });

    expect(payload.opexComposition.length).toBeGreaterThan(0);
    expect(payload.revenueComposition.slices.length).toBe(2);
    expect(payload.revenueComposition.totalOperatingRevenue).toBe(
      report.summary.totalOperatingRevenue
    );
    expect(payload.periodComparisonSeries.length).toBe(5);
    expect(payload.headlineDeltas.merchandiseGrossMarginPct.currentPct).toBe(
      report.summary.merchandiseGrossMarginPct
    );

    const toolbarHtml = renderToStaticMarkup(
      React.createElement(ReportsToolbar, { params, period })
    );
    expect(toolbarHtml).toContain("/api/reports/export?format=csv");
    expect(toolbarHtml).toContain("/api/reports/export?format=xlsx");
    expect(toolbarHtml).toContain("/analyst?prompt=");

    const headlineHtml = renderToStaticMarkup(
      React.createElement(ReportsHeadlineStrip, {
        report,
        headlineDeltas: payload.headlineDeltas,
      })
    );
    expect(headlineHtml).toContain("Total Operating Revenue");
    expect(headlineHtml).toContain("Merchandise Gross Profit");
    expect(headlineHtml).toContain("Operating Profit (EBIT)");
    expect(headlineHtml).toContain("Net Profit After Tax");
    expect(headlineHtml).toContain("Baseline:");

    const visualsHtml = renderToStaticMarkup(
      React.createElement(ReportsVisualizationsSection, {
        report,
        opexComposition: payload.opexComposition,
        revenueComposition: payload.revenueComposition,
        periodComparisonSeries: payload.periodComparisonSeries,
      })
    );
    expect(visualsHtml).toContain("Revenue, Gross Profit, Expenses &amp; Net Profit Trend");
    expect(visualsHtml).toContain("Period-over-Period Comparison");
    expect(visualsHtml).toContain("Revenue &amp; Gross-to-Net Composition");
    expect(visualsHtml).toContain("Operating Expense Composition");
    expect(visualsHtml).toContain("Revenue-to-Net-Profit Earnings Bridge");

    const compHtml = renderToStaticMarkup(
      React.createElement(ReportsCompositionSection, {
        report,
        headlineDeltas: payload.headlineDeltas,
        opexComposition: payload.opexComposition,
        revenueComposition: payload.revenueComposition,
        periodComparisonSeries: payload.periodComparisonSeries,
      })
    );
    expect(compHtml).toContain("Total Operating Revenue");
    expect(compHtml).toContain("Revenue-to-Net-Profit Earnings Bridge");

    const tableHtml = renderToStaticMarkup(
      React.createElement(PnlStatementTable, {
        report,
        rows: payload.pnlBreakdownRows,
        taxAllocationDisclosure: report.disclosures.taxAllocationMethodology,
      })
    );
    expect(tableHtml).toContain("Operating Profit &amp; Loss Statement");
    expect(tableHtml).toContain("Allocated Illustrative Tax");
    expect(tableHtml).toContain("Reconciled Period Total");

    // Verify all 14 established P&L concepts appear in statement order
    const orderedConcepts = [
      "Gross Merchandise Sales",
      "Less: Discounts",
      "Less: Merchandise Returns &amp; Refunds",
      "Net Merchandise Sales",
      "Less: Cost of Goods Sold (COGS)",
      "Merchandise Gross Profit",
      "Add: Delivery Fee Income",
      "Less: Operating Expenses",
      "Operating Profit (EBIT)",
      "Add: Other Non-operating Income",
      "Less: Finance Costs",
      "Profit Before Tax (PBT)",
      "Less: Illustrative Tax Provisions (Estimated)",
      "Net Profit After Tax",
    ];
    let lastPos = -1;
    for (const label of orderedConcepts) {
      const idx = tableHtml.indexOf(label);
      expect(idx).toBeGreaterThan(lastPos);
      lastPos = idx;
    }

    const taxHtml = renderToStaticMarkup(
      React.createElement(TaxAndVatDisclosures, { report })
    );
    expect(taxHtml).toContain("Illustrative Nigerian Tax Regime Slices");
    expect(taxHtml).toContain("NTA_2025");
    expect(taxHtml).toContain("Simplified VAT Reconciliation Memo");
    expect(taxHtml).toContain("Total Recoverable Input VAT");
    expect(taxHtml).toContain("Illustrative Net VAT Position");
  });

  it("renders multi-regime (Pre-2026 CITA/VATA + NTA 2025) disclosures and handles compare=none comparison card gracefully", () => {
    const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
    const params = parseOverviewSearchParams(
      {
        preset: "custom",
        start: "2025-12-01",
        end: "2026-01-31",
        granularity: "monthly",
        compare: "none",
      },
      bounds
    );
    const period = resolveReportingPeriod({
      bounds,
      preset: params.preset,
      startDate: params.startDate,
      endDate: params.endDate,
      granularity: params.granularity,
      compareMode: params.compareMode,
    });

    const report = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [makeDaily("2025-12-15"), makeDaily("2026-01-15")],
    });

    const payload = composeReportsPayload({
      metadata: META,
      params,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
      report,
    });

    const visualsHtml = renderToStaticMarkup(
      React.createElement(ReportsVisualizationsSection, {
        report,
        opexComposition: payload.opexComposition,
        revenueComposition: payload.revenueComposition,
        periodComparisonSeries: payload.periodComparisonSeries,
      })
    );
    expect(visualsHtml).toContain("Comparison baseline not active");

    const taxHtml = renderToStaticMarkup(
      React.createElement(TaxAndVatDisclosures, { report })
    );
    expect(taxHtml).toContain("PRE_2026_CITA_VATA");
    expect(taxHtml).toContain("NTA_2025");
    expect(taxHtml).toContain("₦65,000,000.00");
  });

  it("degrades cleanly to unavailable when Supabase env variables are absent", async () => {
    const spy = vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValue(false);
    try {
      const result = await getFinancialReportsData({});
      expect(result.status).toBe("unavailable");
      expect(result.metadata.connected).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
