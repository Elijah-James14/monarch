import { z } from "zod";
import type {
  AnalystChatApiResponse,
  AnalystEvidenceMetric,
  AnalystEvidenceTable,
  AnalystPrimaryVisualTopicSchema,
  AnalystStructuredChart,
} from "@/lib/analyst/analyst-contract";
import { d, round2, toMoneyString, ZERO } from "@/lib/finance/precision";
import type { DispatchedToolOutcome } from "@/lib/ai/dispatcher";

export type VisualTopic = z.infer<typeof AnalystPrimaryVisualTopicSchema>;

export const TAX_ESTIMATE_DISCLOSURE =
  "Tax figures are illustrative estimated management provisions only (PRE_2026_CITA_VATA through 2025-12-31; NTA_2025 from 2026-01-01). Accounting Profit Before Tax is not statutory assessable profit.";

export const VAT_MEMO_DISCLOSURE =
  "7.5% Nigerian VAT is extracted from VAT-inclusive retail and delivery charges and excluded from revenue. Illustrative Net VAT Position is a simplified period memo, not necessarily final statutory VAT payable.";

export const ATTRIBUTION_CONVENTION_NOTICE =
  "Single-touch last-click attribution is an analytical convention reflecting orders and refunds recorded through dataset cutoff (2026-11-30), not proof of causal incrementality. Campaign Contribution After COGS, Ad Spend & Payment Fees is not total business net profit.";

type JsonRecord = Record<string, unknown>;

function asRecord(val: unknown): JsonRecord | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as JsonRecord)
    : null;
}

function asArray(val: unknown): JsonRecord[] {
  return Array.isArray(val)
    ? val.map((item) => asRecord(item)).filter((r): r is JsonRecord => r !== null)
    : [];
}

function strVal(obj: JsonRecord | null | undefined, key: string, fallback = ""): string {
  const v = obj?.[key];
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return fallback;
}

function optStr(obj: JsonRecord | null | undefined, key: string): string | null {
  const v = obj?.[key];
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return null;
}

function numVal(obj: JsonRecord | null | undefined, key: string, fallback = 0): number {
  const v = obj?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function findLatestSucceededPayload(
  outcomes: readonly DispatchedToolOutcome[],
  toolName: string
): JsonRecord | null {
  for (let i = outcomes.length - 1; i >= 0; i -= 1) {
    const out = outcomes[i]!;
    const rec = asRecord(out.resultPayload);
    if (out.succeeded && out.toolName === toolName && rec) {
      return rec;
    }
  }
  return null;
}

function fmtPpDiff(curPct?: string | null, prevPct?: string | null): string | null {
  if (!curPct || !prevPct) return null;
  const diff = round2(d(curPct).minus(d(prevPct)));
  return `${diff.gt(ZERO) ? "+" : ""}${diff.toFixed(2)} pp`;
}

function addUniqueDisclosure(target: string[], note: string | null | undefined): void {
  const cleaned = note?.trim();
  if (!cleaned) return;
  if (!target.includes(cleaned)) {
    target.push(cleaned);
  }
}

function collectToolStatusDisclosures(outcomes: readonly DispatchedToolOutcome[]): string[] {
  const notes: string[] = [];
  for (const tc of outcomes) {
    if (!tc.succeeded) {
      addUniqueDisclosure(
        notes,
        `Incomplete retrieval (${tc.toolName}): ${tc.errorMessage ?? tc.errorCode ?? "tool execution failed"}. Unretrieved segments are omitted rather than estimated.`
      );
      continue;
    }
    const payload = asRecord(tc.resultPayload);
    if (payload && Array.isArray(payload.clampNotices)) {
      for (const notice of payload.clampNotices) {
        if (typeof notice === "string") addUniqueDisclosure(notes, notice);
      }
    }
    addUniqueDisclosure(notes, optStr(payload, "columnsGranularityAdjustedNote"));
    addUniqueDisclosure(notes, optStr(payload, "trendGranularityAdjustedNote"));
    addUniqueDisclosure(notes, optStr(payload, "productRollupNote"));
  }
  return notes;
}

function buildProfitabilityOrMarginEvidence(
  outcomes: readonly DispatchedToolOutcome[],
  topic: VisualTopic
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const pnl = findLatestSucceededPayload(outcomes, "get_profit_and_loss");
  const overview = findLatestSucceededPayload(outcomes, "get_business_overview");

  const disclosures: string[] = [];
  const pnlSummary = asRecord(pnl?.summary);

  if (pnl && pnlSummary) {
    const varMap = new Map<string, JsonRecord>(
      asArray(pnl.variances).map((v) => [strVal(v, "lineKey"), v])
    );
    const periodComp = asRecord(asRecord(pnl.period)?.comparison);
    const hasComp = Boolean(periodComp?.available === true && pnl.comparisonSummary);

    const netDeltaPct = hasComp ? optStr(varMap.get("net_merchandise_sales"), "deltaPct") : null;
    const gpDeltaPct = hasComp ? optStr(varMap.get("merchandise_gross_profit"), "deltaPct") : null;
    const ebitDeltaPct = hasComp ? optStr(varMap.get("operating_profit_ebit"), "deltaPct") : null;
    const npatDeltaPct = hasComp ? optStr(varMap.get("net_profit_after_tax"), "deltaPct") : null;

    const netMerchSales = strVal(pnlSummary, "netMerchandiseSales", "0.00");
    const grossProfit = strVal(pnlSummary, "merchandiseGrossProfit", "0.00");
    const grossMarginPct = strVal(pnlSummary, "merchandiseGrossMarginPct", "0.00");
    const ebit = strVal(pnlSummary, "operatingProfitEbit", "0.00");
    const opMarginPct = strVal(pnlSummary, "operatingMarginPct", "0.00");
    const npat = strVal(pnlSummary, "netProfitAfterTax", "0.00");
    const netMarginPct = strVal(pnlSummary, "netMarginPct", "0.00");

    const metrics: AnalystEvidenceMetric[] = [
      {
        label: "Net Merch. Sales",
        value: netMerchSales,
        kind: "money",
        deltaPct: netDeltaPct,
        positiveIsGood: true,
      },
      {
        label: `Gross Profit (${grossMarginPct}%)`,
        value: grossProfit,
        kind: "money",
        deltaPct: gpDeltaPct,
        positiveIsGood: true,
      },
      {
        label: `EBIT (${opMarginPct}%)`,
        value: ebit,
        kind: "money",
        emphasizeNegative: true,
        deltaPct: ebitDeltaPct,
        positiveIsGood: true,
      },
      {
        label: `Net Profit (${netMarginPct}%)`,
        value: npat,
        kind: "money",
        emphasizeNegative: true,
        deltaPct: npatDeltaPct,
        positiveIsGood: true,
      },
    ];

    const opex = asRecord(pnlSummary.operatingExpenses);
    const totalOpex = strVal(opex, "totalOperatingExpenses", "0.00");
    const opexRows = [
      { label: "Payroll & Operations", amt: strVal(opex, "payrollAndOperations", "0.00") },
      { label: "Marketing & Advertising", amt: strVal(opex, "marketingAndAdvertising", "0.00") },
      { label: "Fulfillment & Courier", amt: strVal(opex, "fulfillmentAndCourier", "0.00") },
      { label: "Payment Processing Fees", amt: strVal(opex, "paymentProcessingFees", "0.00") },
      { label: "Rent & Utilities", amt: strVal(opex, "rentAndUtilities", "0.00") },
      { label: "Software & Platform", amt: strVal(opex, "softwareAndPlatform", "0.00") },
      { label: "Inventory Write-offs", amt: strVal(opex, "inventoryWriteoffs", "0.00") },
    ].sort((a, b) => d(b.amt).cmp(d(a.amt)));

    const gms = strVal(pnlSummary, "grossMerchandiseSales", "0.00");
    const disc = strVal(pnlSummary, "discounts", "0.00");
    const refunds = strVal(pnlSummary, "merchandiseReturnsAndRefunds", "0.00");
    const discAndRefunds = toMoneyString(d(disc).plus(d(refunds)).negated());
    const cogsNeg = toMoneyString(d(strVal(pnlSummary, "cogs", "0.00")).negated());
    const deliveryFee = strVal(pnlSummary, "deliveryFeeIncome", "0.00");
    const opexNeg = toMoneyString(d(totalOpex).negated());
    const taxProvNeg = toMoneyString(
      d(strVal(pnlSummary, "illustrativeTaxProvisions", "0.00")).negated()
    );
    const taxSlices = asArray(pnlSummary.taxBreakdownByRegime);

    const pnlTable: AnalystEvidenceTable = {
      title: `Operating P&L Summary (${strVal(pnlSummary, "startDate")} to ${strVal(pnlSummary, "endDate")}, Ex-VAT)`,
      columns: [
        { label: "Statement Line" },
        { label: "Amount (NGN)", numeric: true },
        { label: "Basis", numeric: true },
      ],
      rows: [
        [
          { text: "Gross Merchandise Sales" },
          { text: gms, money: gms },
          { text: "Ex-VAT" },
        ],
        [
          { text: "Discounts & Refunds" },
          { text: discAndRefunds, money: discAndRefunds, emphasizeNegative: true },
          { text: `${numVal(pnlSummary, "refundCount")} refunds` },
        ],
        [
          { text: "COGS (Historical MWAC)" },
          { text: cogsNeg, money: cogsNeg, emphasizeNegative: true },
          { text: "At sale cost" },
        ],
        [
          { text: "Delivery Fee Income" },
          { text: deliveryFee, money: deliveryFee },
          { text: "Above EBIT" },
        ],
        [
          { text: "Operating Expenses" },
          { text: opexNeg, money: opexNeg, emphasizeNegative: true },
          { text: "7 groups" },
        ],
        [
          { text: "Illustrative Tax Provisions" },
          { text: taxProvNeg, money: taxProvNeg, emphasizeNegative: true },
          {
            text:
              taxSlices.length > 0
                ? taxSlices.map((t) => strVal(t, "regimeCode")).join(" + ")
                : "Illustrative",
          },
        ],
        [
          { text: "Net Profit After Tax" },
          { text: npat, money: npat, emphasizeNegative: true },
          { text: `${netMarginPct}% margin` },
        ],
      ],
    };

    const chart: AnalystStructuredChart =
      topic === "margin_decline"
        ? {
            title: "Operating Expense Breakdown (NGN)",
            tone: "cost",
            valueFormat: "currency",
            seriesLabel: "Expense",
            points: opexRows.slice(0, 6).map((r) => ({
              label: r.label.split(" ")[0] ?? r.label,
              fullLabel: r.label,
              value: d(r.amt).toNumber(),
              exactDisplay: r.amt,
            })),
          }
        : {
            title: "Earnings Tiers (NGN)",
            tone: "profit",
            valueFormat: "currency",
            seriesLabel: "Amount",
            points: [
              {
                label: "Net Sales",
                value: d(netMerchSales).toNumber(),
                exactDisplay: netMerchSales,
              },
              {
                label: "Gross Profit",
                value: d(grossProfit).toNumber(),
                exactDisplay: grossProfit,
                negative: d(grossProfit).lt(ZERO),
              },
              {
                label: "EBIT",
                value: d(ebit).toNumber(),
                exactDisplay: ebit,
                negative: d(ebit).lt(ZERO),
              },
              {
                label: "NPAT",
                value: d(npat).toNumber(),
                exactDisplay: npat,
                negative: d(npat).lt(ZERO),
              },
            ],
          };

    const discObj = asRecord(pnl.disclosures);
    addUniqueDisclosure(disclosures, optStr(discObj, "taxMethodology") ?? TAX_ESTIMATE_DISCLOSURE);
    addUniqueDisclosure(disclosures, optStr(discObj, "vatMethodology") ?? VAT_MEMO_DISCLOSURE);

    return { metrics, table: pnlTable, chart, disclosures };
  }

  const k = asRecord(overview?.kpis);
  if (overview && k) {
    const periodComp = asRecord(asRecord(overview.period)?.comparison);
    const hasComp = Boolean(periodComp?.available === true);

    const kNet = asRecord(k.netMerchandiseSales);
    const kGp = asRecord(k.merchandiseGrossProfit);
    const kGpPct = asRecord(k.merchandiseGrossMarginPct);
    const kEbit = asRecord(k.operatingProfitEbit);
    const kOpPct = asRecord(k.operatingMarginPct);
    const kNpat = asRecord(k.netProfitAfterTax);
    const kNetPct = asRecord(k.netMarginPct);

    const netMerchSales = strVal(kNet, "current", "0.00");
    const grossProfit = strVal(kGp, "current", "0.00");
    const ebit = strVal(kEbit, "current", "0.00");
    const npat = strVal(kNpat, "current", "0.00");

    const metrics: AnalystEvidenceMetric[] = [
      {
        label: "Net Merch. Sales",
        value: netMerchSales,
        kind: "money",
        deltaPct: hasComp ? optStr(kNet, "deltaPct") : null,
        positiveIsGood: true,
      },
      {
        label: `Gross Profit (${strVal(kGpPct, "currentPct", "0.00")}%)`,
        value: grossProfit,
        kind: "money",
        deltaPct: hasComp ? optStr(kGp, "deltaPct") : null,
        positiveIsGood: true,
      },
      {
        label: `EBIT (${strVal(kOpPct, "currentPct", "0.00")}%)`,
        value: ebit,
        kind: "money",
        emphasizeNegative: true,
        deltaPct: hasComp ? optStr(kEbit, "deltaPct") : null,
        positiveIsGood: true,
      },
      {
        label: `Net Profit (${strVal(kNetPct, "currentPct", "0.00")}%)`,
        value: npat,
        kind: "money",
        emphasizeNegative: true,
        deltaPct: hasComp ? optStr(kNpat, "deltaPct") : null,
        positiveIsGood: true,
      },
    ];

    const chart: AnalystStructuredChart = {
      title: "Earnings Tiers (NGN)",
      tone: "profit",
      valueFormat: "currency",
      seriesLabel: "Amount",
      points: [
        {
          label: "Net Sales",
          value: d(netMerchSales).toNumber(),
          exactDisplay: netMerchSales,
        },
        {
          label: "Gross Profit",
          value: d(grossProfit).toNumber(),
          exactDisplay: grossProfit,
          negative: d(grossProfit).lt(ZERO),
        },
        {
          label: "EBIT",
          value: d(ebit).toNumber(),
          exactDisplay: ebit,
          negative: d(ebit).lt(ZERO),
        },
        {
          label: "NPAT",
          value: d(npat).toNumber(),
          exactDisplay: npat,
          negative: d(npat).lt(ZERO),
        },
      ],
    };

    const discObj = asRecord(overview.disclosures);
    addUniqueDisclosure(disclosures, optStr(discObj, "taxMethodology") ?? TAX_ESTIMATE_DISCLOSURE);
    addUniqueDisclosure(disclosures, optStr(discObj, "vatMethodology") ?? VAT_MEMO_DISCLOSURE);
    return { metrics, chart, disclosures };
  }

  return null;
}

function buildComparisonEvidence(
  outcomes: readonly DispatchedToolOutcome[]
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const cmp = findLatestSucceededPayload(outcomes, "compare_reporting_periods");
  if (!cmp) {
    return buildProfitabilityOrMarginEvidence(outcomes, "profitability");
  }

  const lineMap = new Map<string, JsonRecord>(
    asArray(cmp.lineVariances).map((l) => [strVal(l, "lineKey"), l])
  );
  const netLine = lineMap.get("net_merchandise_sales");
  const gpLine = lineMap.get("merchandise_gross_profit");
  const ebitLine = lineMap.get("operating_profit_ebit");
  const npatLine = lineMap.get("net_profit_after_tax");

  const primaryWin = asRecord(cmp.primaryWindow);
  const baselineWin = asRecord(cmp.baselineWindow);
  const headline = asRecord(cmp.headlineMetrics);
  const gpMargin = asRecord(headline?.merchandiseGrossMarginPct);
  const opMargin = asRecord(headline?.operatingMarginPct);
  const netMargin = asRecord(headline?.netMarginPct);

  const disclosures: string[] = [TAX_ESTIMATE_DISCLOSURE];
  addUniqueDisclosure(disclosures, optStr(cmp, "equalDurationNote"));
  addUniqueDisclosure(disclosures, optStr(cmp, "unavailableReason"));

  const metrics: AnalystEvidenceMetric[] = [
    {
      label: "Net Merch. Sales",
      value: strVal(netLine, "current", "0.00"),
      kind: "money",
      deltaPct: optStr(netLine, "deltaPct"),
      positiveIsGood: true,
      note: primaryWin
        ? `${strVal(primaryWin, "startDate")}..${strVal(primaryWin, "endDate")}`
        : undefined,
    },
    {
      label: `Gross Margin (${strVal(gpMargin, "currentPct", "0.00")}%)`,
      value: strVal(gpLine, "current", "0.00"),
      kind: "money",
      deltaPct: optStr(gpLine, "deltaPct"),
      positiveIsGood: true,
      note:
        fmtPpDiff(optStr(gpMargin, "currentPct"), optStr(gpMargin, "previousPct")) ??
        undefined,
    },
    {
      label: `EBIT (${strVal(opMargin, "currentPct", "0.00")}%)`,
      value: strVal(ebitLine, "current", "0.00"),
      kind: "money",
      emphasizeNegative: true,
      deltaPct: optStr(ebitLine, "deltaPct"),
      positiveIsGood: true,
    },
    {
      label: `Net Profit (${strVal(netMargin, "currentPct", "0.00")}%)`,
      value: strVal(npatLine, "current", "0.00"),
      kind: "money",
      emphasizeNegative: true,
      deltaPct: optStr(npatLine, "deltaPct"),
      positiveIsGood: true,
    },
  ];

  const keyRowKeys = [
    "gross_merchandise_sales",
    "net_merchandise_sales",
    "cogs",
    "merchandise_gross_profit",
    "total_operating_expenses",
    "operating_profit_ebit",
    "illustrative_tax_provisions",
    "net_profit_after_tax",
  ];

  const selectedRows = keyRowKeys
    .map((k) => lineMap.get(k))
    .filter((v): v is JsonRecord => Boolean(v));

  const table: AnalystEvidenceTable = {
    title: baselineWin
      ? `Period Comparison (${strVal(primaryWin, "startDate")}..${strVal(primaryWin, "endDate")} vs ${strVal(baselineWin, "startDate")}..${strVal(baselineWin, "endDate")})`
      : `Reporting Period Bridge (${strVal(primaryWin, "startDate")}..${strVal(primaryWin, "endDate")})`,
    columns: [
      { label: "P&L Line" },
      { label: "Primary", numeric: true },
      { label: "Baseline", numeric: true },
      { label: "Delta", numeric: true },
    ],
    rows: selectedRows.map((l) => {
      const prev = optStr(l, "previous");
      const deltaAmt = optStr(l, "deltaAmount");
      const cur = strVal(l, "current", "0.00");
      return [
        { text: strVal(l, "label") },
        { text: cur, money: cur, emphasizeNegative: true },
        {
          text: prev ?? "—",
          ...(prev !== null ? { money: prev, emphasizeNegative: true } : {}),
        },
        {
          text: deltaAmt ?? "—",
          ...(deltaAmt !== null ? { money: deltaAmt, emphasizeNegative: true } : {}),
        },
      ];
    }),
  };

  return { metrics, table, disclosures };
}

function buildProductEvidence(
  outcomes: readonly DispatchedToolOutcome[]
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const prod = findLatestSucceededPayload(outcomes, "get_product_profitability");
  const t = asRecord(prod?.catalogTotals);
  if (!prod || !t) return null;

  const products = asArray(prod.products);
  const variants = asArray(prod.variants);
  const categories = asArray(prod.categories);
  const items = products.length > 0 ? products : variants.length > 0 ? variants : categories;

  const metrics: AnalystEvidenceMetric[] = [
    {
      label: "Catalog Merch. Sales",
      value: strVal(t, "netMerchandiseSales", "0.00"),
      kind: "money",
    },
    {
      label: `Gross Profit (${strVal(t, "merchandiseGrossMarginPct", "0.00")}%)`,
      value: strVal(t, "merchandiseGrossProfit", "0.00"),
      kind: "money",
      emphasizeNegative: true,
    },
    {
      label: "Units Sold",
      value: numVal(t, "totalUnitsSold").toLocaleString("en-NG"),
      kind: "count",
    },
    {
      label: "Damaged Cost Memo",
      value: strVal(t, "totalDamagedCostMemo", "0.00"),
      kind: "money",
    },
  ];

  const isVariant = variants.length > 0;
  const isProduct = products.length > 0;

  const table: AnalystEvidenceTable = {
    title: isProduct
      ? "Product Profitability (Ex-VAT, MWAC COGS)"
      : isVariant
        ? "SKU Variant Profitability (Ex-VAT, MWAC COGS)"
        : "Category Profitability (Ex-VAT, MWAC COGS)",
    columns: [
      { label: isProduct ? "Product" : isVariant ? "SKU Variant" : "Category" },
      { label: "Units", numeric: true },
      { label: "Net Sales", numeric: true },
      { label: "Gross Profit", numeric: true },
    ],
    rows: items.slice(0, 8).map((row) => {
      const sales = strVal(row, "netMerchandiseSales", "0.00");
      const gp = strVal(row, "merchandiseGrossProfit", "0.00");
      return [
        {
          text: optStr(row, "productName") ?? optStr(row, "sku") ?? strVal(row, "categoryName", "Item"),
        },
        { text: numVal(row, "unitsSold").toLocaleString("en-NG") },
        { text: sales, money: sales },
        { text: gp, money: gp, emphasizeNegative: true },
      ];
    }),
  };

  const chart: AnalystStructuredChart | undefined =
    items.length > 0
      ? {
          title: "Top Contributors by Gross Profit (NGN)",
          tone: "profit",
          valueFormat: "currency",
          seriesLabel: "Gross Profit",
          points: items.slice(0, 6).map((row) => {
            const label =
              optStr(row, "productName") ?? optStr(row, "sku") ?? strVal(row, "categoryName", "Item");
            const gp = strVal(row, "merchandiseGrossProfit", "0.00");
            return {
              label: label.length > 16 ? `${label.slice(0, 15)}…` : label,
              fullLabel: label,
              value: d(gp).toNumber(),
              exactDisplay: gp,
              negative: d(gp).lt(ZERO),
            };
          }),
        }
      : undefined;

  const disclosures: string[] = [];
  addUniqueDisclosure(disclosures, optStr(prod, "returnRateMethodologyDisclosure"));
  return { metrics, table, chart, disclosures };
}

function buildInventoryHealthEvidence(
  outcomes: readonly DispatchedToolOutcome[]
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const inv = findLatestSucceededPayload(outcomes, "get_inventory_health");
  const v = asRecord(inv?.valuationTotals);
  if (!inv || !v) return null;

  const ac = asRecord(v.alertCounts);
  const oosQueue = asArray(inv.outOfStockPriorityQueue);
  const alertVariants = asArray(inv.filteredAlertVariants);
  const isOosOnly = oosQueue.length > 0;
  const queue = isOosOnly ? oosQueue : alertVariants;

  const metrics: AnalystEvidenceMetric[] = [
    {
      label: "Out-of-Stock SKUs",
      value: String(numVal(ac, "outOfStock")),
      kind: "count",
      note: `${numVal(ac, "lowStock")} low stock`,
    },
    {
      label: "Slow-Moving SKUs",
      value: String(numVal(ac, "slowMoving")),
      kind: "count",
      note: `${numVal(ac, "highReturn")} high return`,
    },
    {
      label: "Inventory Value (MWAC)",
      value: strVal(v, "totalInventoryValuation", "0.00"),
      kind: "money",
      note: `As of ${strVal(inv, "snapshotAsOfDate")}`,
    },
    {
      label: "Deadstock Capital",
      value: strVal(v, "deadstockCapitalValue", "0.00"),
      kind: "money",
    },
  ];

  const table: AnalystEvidenceTable = {
    title: isOosOnly
      ? "Out-of-Stock Priority Replenishment Queue"
      : "Inventory Health Alert Queue",
    columns: [
      { label: "SKU" },
      { label: "Product" },
      { label: "On Hand", numeric: true },
      { label: "30d Sold", numeric: true },
    ],
    rows: queue.slice(0, 8).map((item) => {
      const size = optStr(item, "size");
      return [
        { text: strVal(item, "sku") },
        { text: `${strVal(item, "productName")}${size ? ` (${size})` : ""}` },
        { text: isOosOnly ? "0" : String(numVal(item, "onHandQty")) },
        { text: String(numVal(item, "trailing30dUnitsSold")) },
      ];
    }),
  };

  const disclosures: string[] = [];
  addUniqueDisclosure(disclosures, optStr(inv, "velocityAssumptionsDisclosure"));
  addUniqueDisclosure(disclosures, optStr(inv, "returnRateMethodologyDisclosure"));
  return { metrics, table, disclosures };
}

function buildMarketingEvidence(
  outcomes: readonly DispatchedToolOutcome[]
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const mkt = findLatestSucceededPayload(outcomes, "get_marketing_performance");
  const camp = findLatestSucceededPayload(outcomes, "get_campaign_contribution");
  if (!mkt && !camp) return null;

  const sum = asRecord(mkt?.summary);
  const fsum = asRecord(camp?.filteredSummary);

  const roasDisplay = (val: string | null) => (val ? `${val}x` : "N/A (₦0 spend)");

  const metrics: AnalystEvidenceMetric[] = sum
    ? [
        {
          label: "Paid Ad Spend",
          value: strVal(sum, "totalPaidSpend", "0.00"),
          kind: "money",
        },
        {
          label: "Period Attrib. Sales",
          value: strVal(sum, "totalAttributedPaidNetSales", "0.00"),
          kind: "money",
        },
        {
          label: "Cohort Paid ROAS",
          value: roasDisplay(optStr(sum, "cohortPaidRoas")),
          kind: "text",
          note: `Blended: ${optStr(sum, "blendedRoas") ?? "—"}x`,
        },
        {
          label: "Cohort Paid Contrib.",
          value: strVal(sum, "cohortPaidContributionAfterFees", "0.00"),
          kind: "money",
          emphasizeNegative: true,
        },
      ]
    : [
        {
          label: "Filtered Spend",
          value: strVal(fsum, "spendAmount", "0.00"),
          kind: "money",
        },
        {
          label: "Cohort Net Sales",
          value: strVal(fsum, "cohortNetSales", "0.00"),
          kind: "money",
        },
        {
          label:
            optStr(fsum, "cohortRoas") !== null || d(strVal(fsum, "spendAmount", "0.00")).isZero()
              ? "Cohort ROAS"
              : "Matching Campaigns",
          value:
            optStr(fsum, "cohortRoas") !== null
              ? `${optStr(fsum, "cohortRoas")}x`
              : d(strVal(fsum, "spendAmount", "0.00")).isZero()
                ? "N/A (₦0 spend)"
                : String(numVal(fsum, "count")),
          kind:
            optStr(fsum, "cohortRoas") !== null || d(strVal(fsum, "spendAmount", "0.00")).isZero()
              ? "text"
              : "count",
          ...(optStr(fsum, "cohortRoas") === null && !d(strVal(fsum, "spendAmount", "0.00")).isZero()
            ? { note: `${numVal(fsum, "underperformingCount")} underperforming` }
            : {}),
        },
        {
          label: "Cohort Contrib.",
          value: strVal(fsum, "cohortContributionAfterFees", "0.00"),
          kind: "money",
          emphasizeNegative: true,
        },
      ];

  const campaigns = asArray(camp?.campaigns);
  const channels = asArray(mkt?.channels);
  const isCampaignTable = campaigns.length > 0 || Boolean(camp);
  const rowsList = isCampaignTable ? campaigns : channels;

  const table: AnalystEvidenceTable = {
    title: isCampaignTable
      ? `Campaign Contribution After COGS, Ad Spend & Payment Fees (Cutoff ${strVal(camp, "cohortCutoffDate")})`
      : "Marketing Channel Performance (Order-Cohort Efficiency)",
    columns: [
      { label: isCampaignTable ? "Campaign" : "Channel" },
      { label: "Spend", numeric: true },
      { label: "Cohort ROAS", numeric: true },
      { label: "Contrib. After Fees", numeric: true },
    ],
    rows: rowsList.slice(0, 8).map((row) => {
      const spend = strVal(row, "spendAmount", "0.00");
      const roasVal = optStr(row, "cohortRoas");
      const contribVal = strVal(row, "cohortContributionAfterFees", "0.00");
      return [
        { text: optStr(row, "campaignName") ?? strVal(row, "channelName", "Item") },
        { text: spend, money: spend },
        { text: roasVal !== null ? `${roasVal}x` : "—" },
        { text: contribVal, money: contribVal, emphasizeNegative: true },
      ];
    }),
  };

  const chart: AnalystStructuredChart | undefined =
    rowsList.length > 0
      ? {
          title: isCampaignTable
            ? "Campaign Contribution After Fees (NGN)"
            : "Channel Contribution After Fees (NGN)",
          tone: "profit",
          valueFormat: "currency",
          seriesLabel: "Contribution After Fees",
          points: rowsList.slice(0, 6).map((row) => {
            const name = optStr(row, "campaignName") ?? strVal(row, "channelName", "Item");
            const val = strVal(row, "cohortContributionAfterFees", "0.00");
            return {
              label: name.length > 16 ? `${name.slice(0, 15)}…` : name,
              fullLabel: name,
              value: d(val).toNumber(),
              exactDisplay: val,
              negative: d(val).lt(ZERO),
            };
          }),
        }
      : undefined;

  const disclosures: string[] = [ATTRIBUTION_CONVENTION_NOTICE];
  addUniqueDisclosure(disclosures, optStr(camp, "underperformanceThresholdDisclosure"));
  addUniqueDisclosure(disclosures, optStr(camp, "cohortMethodologyDisclosure"));
  const mktDisc = asRecord(mkt?.disclosures);
  addUniqueDisclosure(disclosures, optStr(mktDisc, "cohortMethodologyDisclosure"));
  return { metrics, table, chart, disclosures };
}

function buildRiskEvidence(
  outcomes: readonly DispatchedToolOutcome[]
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const risk = findLatestSucceededPayload(outcomes, "get_risk_signals");
  const c = asRecord(risk?.countsBySeverity);
  if (!risk || !c) return null;

  const signals = asArray(risk.signals);

  const metrics: AnalystEvidenceMetric[] = [
    { label: "Total Risk Signals", value: String(numVal(c, "total", signals.length)), kind: "count" },
    { label: "High Severity", value: String(numVal(c, "high")), kind: "count" },
    { label: "Medium Severity", value: String(numVal(c, "medium")), kind: "count" },
    { label: "Informational", value: String(numVal(c, "info")), kind: "count" },
  ];

  const table: AnalystEvidenceTable = {
    title: "Deterministic Business Risk Signals",
    columns: [
      { label: "Signal" },
      { label: "Severity" },
      { label: "Entity" },
      { label: "Metric", numeric: true },
    ],
    rows: signals.slice(0, 8).map((sig) => {
      const sev = strVal(sig, "severity", "info");
      return [
        { text: strVal(sig, "title") },
        {
          text: sev,
          badgeVariant:
            sev === "high" ? "negative" : sev === "medium" ? "warning" : "info",
        },
        { text: strVal(sig, "affectedEntityLabel") },
        { text: optStr(sig, "metricValue") ?? "—" },
      ];
    }),
  };

  return {
    metrics,
    table,
    disclosures: [
      "Risk signals evaluate deterministic finance, stock velocity, and campaign contribution thresholds over the selected window.",
    ],
  };
}

function buildSalesGeographyEvidence(
  outcomes: readonly DispatchedToolOutcome[]
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const sales = findLatestSucceededPayload(outcomes, "get_sales_analytics");
  const s = asRecord(sales?.summary);
  if (!sales || !s) return null;

  const k = asRecord(sales.kpisWithComparison);
  const kNet = asRecord(k?.netMerchandiseSales);
  const states = asArray(sales.topStates);

  const metrics: AnalystEvidenceMetric[] = [
    {
      label: "Net Merch. Sales",
      value: strVal(s, "netMerchandiseSales", "0.00"),
      kind: "money",
      deltaPct: optStr(kNet, "deltaPct"),
      positiveIsGood: true,
    },
    {
      label: "Total Orders",
      value: numVal(s, "orderCount").toLocaleString("en-NG"),
      kind: "count",
    },
    {
      label: "Net AOV",
      value: strVal(s, "netAov", "0.00"),
      kind: "money",
    },
    {
      label: "Delivery Fee Income",
      value: strVal(s, "deliveryFeeIncome", "0.00"),
      kind: "money",
    },
  ];

  const table: AnalystEvidenceTable = {
    title: "Top Nigerian States by Net Merchandise Sales",
    columns: [
      { label: "State" },
      { label: "Orders", numeric: true },
      { label: "Net Sales", numeric: true },
      { label: "Share", numeric: true },
    ],
    rows: states.slice(0, 8).map((st) => {
      const salesAmt = strVal(st, "netMerchandiseSales", "0.00");
      return [
        { text: strVal(st, "shippingState") },
        { text: numVal(st, "orderCount").toLocaleString("en-NG") },
        { text: salesAmt, money: salesAmt },
        { text: `${strVal(st, "shareOfNetSalesPct", "0.00")}%` },
      ];
    }),
  };

  const chart: AnalystStructuredChart | undefined =
    states.length > 0
      ? {
          title: "Top Nigerian States (Net Sales, NGN)",
          tone: "revenue",
          valueFormat: "currency",
          seriesLabel: "Net Sales",
          points: states.slice(0, 6).map((st) => {
            const val = strVal(st, "netMerchandiseSales", "0.00");
            return {
              label: strVal(st, "shippingState"),
              value: d(val).toNumber(),
              exactDisplay: val,
            };
          }),
        }
      : undefined;

  const disclosures: string[] = [
    VAT_MEMO_DISCLOSURE,
    "Per-state courier expense breakdown is tracked at Lagos vs Outside Lagos zone level only.",
  ];
  addUniqueDisclosure(disclosures, optStr(sales, "customerSplitBasisNote"));
  return { metrics, table, chart, disclosures };
}

function buildDatasetContextEvidence(
  outcomes: readonly DispatchedToolOutcome[]
): NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null {
  const ctx = findLatestSucceededPayload(outcomes, "get_dataset_context");
  if (!ctx) return null;

  const profiles = asArray(ctx.taxProfiles);
  const metrics: AnalystEvidenceMetric[] = [
    {
      label: "Business Entity",
      value: strVal(ctx, "businessName", "MONARCH MENSWEAR"),
      kind: "text",
    },
    {
      label: "Dataset Window",
      value: `${strVal(ctx, "earliestDate")} – ${strVal(ctx, "asOfDate")}`,
      kind: "text",
    },
    {
      label: "Fixed Assets Basis",
      value: strVal(ctx, "assumedFixedAssetsValue", "65000000.00"),
      kind: "money",
    },
    {
      label: "Tax Profiles",
      value: String(profiles.length),
      kind: "count",
    },
  ];

  return {
    metrics,
    disclosures: [TAX_ESTIMATE_DISCLOSURE, VAT_MEMO_DISCLOSURE],
  };
}

/**
 * Deterministically assembles UI `verifiedEvidence` exclusively from succeeded
 * backend BI tool payloads. Gemini prose numbers are NEVER placed in `verifiedEvidence`.
 */
export function buildVerifiedEvidenceFromOutcomes(
  outcomes: readonly DispatchedToolOutcome[],
  topic: VisualTopic
): AnalystChatApiResponse["verifiedEvidence"] {
  const succeeded = outcomes.filter((o) => o.succeeded);
  const statusNotes = collectToolStatusDisclosures(outcomes);

  if (succeeded.length === 0) {
    if (statusNotes.length === 0) return null;
    return {
      metrics: [],
      disclosures: statusNotes,
    };
  }

  let assembled: NonNullable<AnalystChatApiResponse["verifiedEvidence"]> | null = null;

  if (topic === "profitability" || topic === "margin_decline") {
    assembled = buildProfitabilityOrMarginEvidence(outcomes, topic);
  } else if (topic === "period_comparison") {
    assembled = buildComparisonEvidence(outcomes);
  } else if (topic === "products_gross_profit") {
    assembled = buildProductEvidence(outcomes);
  } else if (topic === "stockout_risk") {
    assembled = buildInventoryHealthEvidence(outcomes);
  } else if (topic === "marketing_campaigns") {
    assembled = buildMarketingEvidence(outcomes);
  } else if (topic === "business_risks") {
    assembled = buildRiskEvidence(outcomes);
  } else if (topic === "sales_geography") {
    assembled = buildSalesGeographyEvidence(outcomes);
  }

  if (!assembled) {
    assembled =
      buildProfitabilityOrMarginEvidence(outcomes, "profitability") ??
      buildComparisonEvidence(outcomes) ??
      buildSalesGeographyEvidence(outcomes) ??
      buildMarketingEvidence(outcomes) ??
      buildProductEvidence(outcomes) ??
      buildInventoryHealthEvidence(outcomes) ??
      buildRiskEvidence(outcomes) ??
      buildDatasetContextEvidence(outcomes);
  }

  if (!assembled) return null;

  const mergedDisclosures = [...assembled.disclosures];
  for (const note of statusNotes) {
    addUniqueDisclosure(mergedDisclosures, note);
  }

  return {
    metrics: assembled.metrics,
    ...(assembled.table ? { table: assembled.table } : {}),
    ...(assembled.chart ? { chart: assembled.chart } : {}),
    disclosures: mergedDisclosures,
  };
}
