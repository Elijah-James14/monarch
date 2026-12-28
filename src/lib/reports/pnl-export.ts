import zlib from "node:zlib";
import type { ProfitAndLossReport } from "@/lib/finance/pnl";

function escapeCsvCell(raw: string): string {
  const needsFormulaGuard =
    raw.length > 0 &&
    (raw[0] === "=" || raw[0] === "+" || raw[0] === "@" || raw[0] === "\t");
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsvRows(rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null>>): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          if (cell === null || cell === undefined) return "";
          return escapeCsvCell(String(cell));
        })
        .join(",")
    )
    .join("\r\n");
}

function formatIsoTimestampForFilename(startDate: string, endDate: string): string {
  return `monarch-pnl-${startDate}-to-${endDate}`;
}

export function buildPnlCsvExport(report: ProfitAndLossReport): {
  filename: string;
  mimeType: string;
  content: string;
} {
  const { datasetContext, period, summary, comparisonSummary, variances, columns, disclosures } =
    report;
  const compareHeader = comparisonSummary
    ? `${period.comparison.mode.toUpperCase()} (${period.comparison.startDate} to ${period.comparison.endDate})`
    : "Comparison (N/A)";

  const lines: Array<Array<string | number | null>> = [
    ["MONARCH Intelligence — Illustrative Operating Profit & Loss Statement"],
    ["Business Entity", datasetContext.businessName],
    ["Currency", `${datasetContext.currencyCode} (Ex-VAT Merchandise & Operating Revenue)`],
    ["Timezone", datasetContext.timezone],
    ["Reporting Period", `${period.startDate} to ${period.endDate} (${period.preset})`],
    ["Granularity", period.granularity],
    ["Comparison Window", compareHeader],
    ["Dataset Cutoff (as_of_date)", datasetContext.asOfDate],
    ["Seed Version", datasetContext.seedVersion],
    [],
    ["1. OPERATING PROFIT & LOSS SUMMARY (NGN)"],
    ["Line Item", "Current Period (NGN)", compareHeader, "Variance (NGN)", "Variance (%)"],
  ];

  for (const row of variances) {
    lines.push([
      row.label,
      row.current,
      row.previous ?? "",
      row.deltaAmount ?? "",
      row.deltaPct !== null ? `${row.deltaPct}%` : "",
    ]);
  }

  lines.push(
    [],
    ["Statement Margins & Key Ratios"],
    ["Merchandise Gross Margin (%)", `${summary.merchandiseGrossMarginPct}%`],
    ["Operating Margin EBIT (%)", `${summary.operatingMarginPct}%`],
    ["Net Profit Margin (%)", `${summary.netMarginPct}%`],
    ["Total Operating Revenue (NGN)", summary.totalOperatingRevenue],
    ["Order Count", summary.orderCount],
    ["Order Item Count", summary.orderItemCount],
    ["Refund Event Count", summary.refundCount],
    [],
    ["2. ILLUSTRATIVE NIGERIAN TAX BREAKDOWN BY EFFECTIVE-DATED REGIME SLICE"],
    [
      "Regime Code",
      "Profile Name",
      "Slice Start",
      "Slice End",
      "Turnover Tier",
      "Annualized Operating Turnover (NGN)",
      "Slice PBT (NGN)",
      "Illustrative CIT (NGN)",
      "Illustrative TET (NGN)",
      "Illustrative Development Levy (NGN)",
      "Total Illustrative Tax (NGN)",
    ]
  );

  for (const slice of summary.taxBreakdownByRegime) {
    lines.push([
      slice.regimeCode,
      slice.profileName,
      slice.sliceStart,
      slice.sliceEnd,
      slice.turnoverTier,
      slice.sliceAnnualizedOperatingTurnover,
      slice.slicePbt,
      slice.illustrativeCorporateIncomeTax,
      slice.illustrativeTertiaryEducationTax,
      slice.illustrativeDevelopmentLevy,
      slice.illustrativeTotalTaxProvision,
    ]);
  }

  lines.push(
    [],
    ["3. SIMPLIFIED VAT RECONCILIATION MEMO (OUTSIDE RECOGNIZED REVENUE)"],
    ["VAT Line", "Amount (NGN)"],
    ["Output VAT Collected (Sales + Taxable Delivery)", summary.vatReconciliationMemo.outputVatCollected],
    ["Less: Output VAT Reversed on Refunds", summary.vatReconciliationMemo.outputVatReversed],
    [
      "Less: Recoverable Input VAT — Inventory Purchases",
      summary.vatReconciliationMemo.recoverableInputVatInventory,
    ],
    [
      "Less: Recoverable Input VAT — Expenses & Marketing",
      summary.vatReconciliationMemo.recoverableInputVatExpensesAndMarketing,
    ],
    ["Total Recoverable Input VAT", summary.vatReconciliationMemo.totalRecoverableInputVat],
    ["Illustrative Net VAT Position", summary.vatReconciliationMemo.illustrativeNetVatPosition],
    [
      "Non-Recoverable VAT Included in Inventory & OpEx",
      summary.vatReconciliationMemo.nonRecoverableVatIncludedInCosts,
    ],
    [],
    ["4. PERIOD COLUMN SCHEDULE"],
    [
      "Bucket",
      "Start Date",
      "End Date",
      "Partial Bucket",
      "Orders",
      "Gross Merchandise Sales",
      "Discounts",
      "Returns & Refunds",
      "Net Merchandise Sales",
      "COGS",
      "Merchandise Gross Profit",
      "Delivery Fee Income",
      "Total Operating Expenses",
      "Operating Profit (EBIT)",
      "Other Income",
      "Finance Costs",
      "Profit Before Tax",
      "Illustrative Tax Provisions",
      "Net Profit After Tax",
      "Tax Label",
    ]
  );

  for (const col of columns) {
    lines.push([
      col.label,
      col.startDate,
      col.endDate,
      col.isPartial ? "Yes" : "No",
      col.orderCount,
      col.grossMerchandiseSales,
      col.discounts,
      col.merchandiseReturnsAndRefunds,
      col.netMerchandiseSales,
      col.cogs,
      col.merchandiseGrossProfit,
      col.deliveryFeeIncome,
      col.operatingExpenses.totalOperatingExpenses,
      col.operatingProfitEbit,
      col.otherNonOperatingIncome,
      col.financeCosts,
      col.profitBeforeTax,
      col.illustrativeTaxProvisions,
      col.netProfitAfterTax,
      col.taxLabel,
    ]);
  }

  lines.push(
    [],
    ["5. GOVERNANCE & ACCOUNTING DISCLOSURES"],
    ["Tax Methodology", disclosures.taxMethodology],
    ["Tax Allocation Methodology", disclosures.taxAllocationMethodology],
    ["VAT Memo Disclosure", disclosures.vatMethodology]
  );

  return {
    filename: `${formatIsoTimestampForFilename(period.startDate, period.endDate)}.csv`,
    mimeType: "text/csv; charset=utf-8",
    content: `\uFEFF${buildCsvRows(lines)}\r\n`,
  };
}

// --- Zero-dependency OOXML (.xlsx) Builder using Node CRC32 + zlib.deflateRawSync ---

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

const CRC32_TABLE = buildCrc32Table();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntryInput {
  name: string;
  content: Buffer;
}

function createZipArchive(entries: readonly ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const uncompressed = entry.content;
    const compressed = zlib.deflateRawSync(uncompressed);
    const useDeflate = compressed.length < uncompressed.length;
    const payload = useDeflate ? compressed : uncompressed;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date (2022-01-01 fixed deterministic DOS date)
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, endRecord]);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colIndexToLetters(colIndex: number): string {
  let n = colIndex + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

type WorksheetCell =
  | { kind: "str"; value: string; style?: number }
  | { kind: "num"; decimalText: string; style?: number };

function strCell(value: string, style = 0): WorksheetCell {
  return { kind: "str", value, style };
}

function moneyCell(decimalText: string, style = 2): WorksheetCell {
  return { kind: "num", decimalText, style };
}

function intCell(val: number, style = 4): WorksheetCell {
  return { kind: "num", decimalText: String(val), style };
}

function pctCell(pctText: string, style = 5): WorksheetCell {
  return { kind: "num", decimalText: pctText, style };
}

function buildWorksheetXml(
  rows: ReadonlyArray<ReadonlyArray<WorksheetCell | null>>,
  colWidths: readonly number[]
): Buffer {
  const colsXml = colWidths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
    )
    .join("");

  const rowXmlParts: string[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    const cellsXml: string[] = [];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (!cell) continue;
      const ref = `${colIndexToLetters(c)}${r + 1}`;
      const styleAttr = cell.style ? ` s="${cell.style}"` : "";
      if (cell.kind === "str") {
        cellsXml.push(
          `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(cell.value)}</t></is></c>`
        );
      } else {
        cellsXml.push(`<c r="${ref}" t="n"${styleAttr}><v>${cell.decimalText}</v></c>`);
      }
    }
    rowXmlParts.push(`<row r="${r + 1}">${cellsXml.join("")}</row>`);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<cols>${colsXml}</cols>
<sheetData>${rowXmlParts.join("")}</sheetData>
</worksheet>`;

  return Buffer.from(xml, "utf8");
}

const OOXML_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="#,##0.00;(#,##0.00);0.00"/>
    <numFmt numFmtId="165" formatCode="0.00&quot;%&quot;"/>
  </numFmts>
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEAF3EE"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top style="thin"/><bottom style="double"/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"/>
    <xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

export function buildPnlXlsxExport(report: ProfitAndLossReport): {
  filename: string;
  mimeType: string;
  buffer: Buffer;
} {
  const { datasetContext, period, summary, comparisonSummary, variances, columns, disclosures } =
    report;
  const compareHeader = comparisonSummary
    ? `${period.comparison.mode.toUpperCase()} (${period.comparison.startDate} to ${period.comparison.endDate})`
    : "Comparison (N/A)";

  // Sheet 1: P&L Statement
  const sheet1Rows: Array<Array<WorksheetCell | null>> = [
    [strCell("MONARCH MENSWEAR — Operating Profit & Loss Statement (NGN, Ex-VAT)", 1)],
    [strCell("Period"), strCell(`${period.startDate} to ${period.endDate} (${period.preset})`)],
    [strCell("Dataset Anchor"), strCell(`${datasetContext.asOfDate} (${datasetContext.seedVersion})`)],
    [strCell("Comparison Baseline"), strCell(compareHeader)],
    [],
    [
      strCell("P&L Line Item", 1),
      strCell("Current Period (NGN)", 1),
      strCell(compareHeader, 1),
      strCell("Variance (NGN)", 1),
      strCell("Variance (%)", 1),
    ],
  ];

  for (const row of variances) {
    const isTotal =
      row.lineKey === "net_profit_after_tax" ||
      row.lineKey === "operating_profit_ebit" ||
      row.lineKey === "merchandise_gross_profit";
    sheet1Rows.push([
      strCell(row.label, isTotal ? 1 : 0),
      moneyCell(row.current, isTotal ? 3 : 2),
      row.previous !== null ? moneyCell(row.previous, isTotal ? 3 : 2) : null,
      row.deltaAmount !== null ? moneyCell(row.deltaAmount, 2) : null,
      row.deltaPct !== null ? pctCell(row.deltaPct, 5) : null,
    ]);
  }

  sheet1Rows.push(
    [],
    [strCell("Key Statement Margins", 1)],
    [strCell("Merchandise Gross Margin"), pctCell(summary.merchandiseGrossMarginPct)],
    [strCell("Operating Margin (EBIT)"), pctCell(summary.operatingMarginPct)],
    [strCell("Net Profit Margin (Illustrative)"), pctCell(summary.netMarginPct)],
    [strCell("Total Operating Revenue (NGN)"), moneyCell(summary.totalOperatingRevenue)]
  );

  // Sheet 2: Period Columns
  const sheet2Rows: Array<Array<WorksheetCell | null>> = [
    [
      strCell("Bucket Label", 1),
      strCell("Start Date", 1),
      strCell("End Date", 1),
      strCell("Partial", 1),
      strCell("Orders", 1),
      strCell("Gross Merch. Sales", 1),
      strCell("Discounts", 1),
      strCell("Returns & Refunds", 1),
      strCell("Net Merch. Sales", 1),
      strCell("COGS", 1),
      strCell("Gross Profit", 1),
      strCell("Delivery Fee Income", 1),
      strCell("Operating Expenses", 1),
      strCell("EBIT", 1),
      strCell("Other Income", 1),
      strCell("Finance Costs", 1),
      strCell("PBT", 1),
      strCell("Illustrative Tax", 1),
      strCell("NPAT", 1),
      strCell("Tax Label", 1),
    ],
  ];

  for (const col of columns) {
    sheet2Rows.push([
      strCell(col.label),
      strCell(col.startDate),
      strCell(col.endDate),
      strCell(col.isPartial ? "Yes" : "No"),
      intCell(col.orderCount),
      moneyCell(col.grossMerchandiseSales),
      moneyCell(col.discounts),
      moneyCell(col.merchandiseReturnsAndRefunds),
      moneyCell(col.netMerchandiseSales),
      moneyCell(col.cogs),
      moneyCell(col.merchandiseGrossProfit),
      moneyCell(col.deliveryFeeIncome),
      moneyCell(col.operatingExpenses.totalOperatingExpenses),
      moneyCell(col.operatingProfitEbit),
      moneyCell(col.otherNonOperatingIncome),
      moneyCell(col.financeCosts),
      moneyCell(col.profitBeforeTax),
      moneyCell(col.illustrativeTaxProvisions),
      moneyCell(col.netProfitAfterTax),
      strCell(col.taxLabel),
    ]);
  }

  // Sheet 3: Tax Regimes
  const sheet3Rows: Array<Array<WorksheetCell | null>> = [
    [strCell("Illustrative Effective-Dated Tax Regimes (Non-Statutory Management Estimates)", 1)],
    [],
    [
      strCell("Regime Code", 1),
      strCell("Profile Name", 1),
      strCell("Slice Start", 1),
      strCell("Slice End", 1),
      strCell("Turnover Tier", 1),
      strCell("Annualized Turnover (NGN)", 1),
      strCell("Slice PBT (NGN)", 1),
      strCell("CIT (NGN)", 1),
      strCell("TET (NGN)", 1),
      strCell("Dev Levy (NGN)", 1),
      strCell("Total Illustrative Tax (NGN)", 1),
    ],
  ];

  for (const slice of summary.taxBreakdownByRegime) {
    sheet3Rows.push([
      strCell(slice.regimeCode),
      strCell(slice.profileName),
      strCell(slice.sliceStart),
      strCell(slice.sliceEnd),
      strCell(slice.turnoverTier),
      moneyCell(slice.sliceAnnualizedOperatingTurnover),
      moneyCell(slice.slicePbt),
      moneyCell(slice.illustrativeCorporateIncomeTax),
      moneyCell(slice.illustrativeTertiaryEducationTax),
      moneyCell(slice.illustrativeDevelopmentLevy),
      moneyCell(slice.illustrativeTotalTaxProvision),
    ]);
  }

  sheet3Rows.push(
    [],
    [strCell("Tax Methodology"), strCell(disclosures.taxMethodology)],
    [strCell("Allocation Methodology"), strCell(disclosures.taxAllocationMethodology)]
  );

  // Sheet 4: VAT Memo
  const sheet4Rows: Array<Array<WorksheetCell | null>> = [
    [strCell("Simplified Period VAT Reconciliation Memo (NGN)", 1), strCell("Amount (NGN)", 1)],
    [strCell("Output VAT Collected (Sales + Taxable Delivery)"), moneyCell(summary.vatReconciliationMemo.outputVatCollected)],
    [strCell("Less: Output VAT Reversed on Refunds"), moneyCell(summary.vatReconciliationMemo.outputVatReversed)],
    [
      strCell("Less: Recoverable Input VAT — Inventory Purchases"),
      moneyCell(summary.vatReconciliationMemo.recoverableInputVatInventory),
    ],
    [
      strCell("Less: Recoverable Input VAT — Operating Expenses & Marketing"),
      moneyCell(summary.vatReconciliationMemo.recoverableInputVatExpensesAndMarketing),
    ],
    [strCell("Total Recoverable Input VAT"), moneyCell(summary.vatReconciliationMemo.totalRecoverableInputVat)],
    [strCell("Illustrative Net VAT Position", 1), moneyCell(summary.vatReconciliationMemo.illustrativeNetVatPosition, 3)],
    [
      strCell("Non-Recoverable Input VAT Included in Costs"),
      moneyCell(summary.vatReconciliationMemo.nonRecoverableVatIncludedInCosts),
    ],
    [],
    [strCell("Disclosure"), strCell(summary.vatReconciliationMemo.disclosure)],
  ];

  const sheetNames = ["P&L Statement", "Period Columns", "Tax Regimes", "VAT Memo"];

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetNames
      .map(
        (name, idx) =>
          `<sheet name="${escapeXml(name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
      )
      .join("")}
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetNames
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join("")}
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetNames
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join("")}
</Types>`;

  const zipBuffer = createZipArchive([
    { name: "[Content_Types].xml", content: Buffer.from(contentTypesXml, "utf8") },
    { name: "_rels/.rels", content: Buffer.from(rootRelsXml, "utf8") },
    { name: "xl/workbook.xml", content: Buffer.from(workbookXml, "utf8") },
    { name: "xl/_rels/workbook.xml.rels", content: Buffer.from(workbookRelsXml, "utf8") },
    { name: "xl/styles.xml", content: Buffer.from(OOXML_STYLES_XML, "utf8") },
    {
      name: "xl/worksheets/sheet1.xml",
      content: buildWorksheetXml(sheet1Rows, [40, 22, 26, 20, 14]),
    },
    {
      name: "xl/worksheets/sheet2.xml",
      content: buildWorksheetXml(
        sheet2Rows,
        [18, 12, 12, 10, 10, 18, 16, 18, 18, 16, 18, 18, 18, 18, 16, 16, 18, 18, 18, 28]
      ),
    },
    {
      name: "xl/worksheets/sheet3.xml",
      content: buildWorksheetXml(sheet3Rows, [20, 32, 12, 12, 16, 24, 18, 18, 18, 18, 22]),
    },
    {
      name: "xl/worksheets/sheet4.xml",
      content: buildWorksheetXml(sheet4Rows, [54, 24]),
    },
  ]);

  return {
    filename: `${formatIsoTimestampForFilename(period.startDate, period.endDate)}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: zipBuffer,
  };
}
