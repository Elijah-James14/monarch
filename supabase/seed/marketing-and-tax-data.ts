import type { TaxProfileRecord } from "../../src/lib/finance/vat-and-tax";

export const DATASET_CONFIG = {
  seedVersion: "monarch-v1-24m",
  businessName: "MONARCH MENSWEAR",
  currencyCode: "NGN",
  timezone: "Africa/Lagos",
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
  assumedFixedAssetsValue: "65000000.00",
} as const;

export const TAX_PROFILES: readonly TaxProfileRecord[] = [
  {
    regimeCode: "PRE_2026_CITA_VATA",
    profileName: "Pre-2026 Nigerian CITA / VATA / TET Regime (Through 2025-12-31)",
    effectiveFrom: "2024-12-01",
    effectiveTo: "2025-12-31",
    vatRate: "0.0750",
    vatInclusivePricing: true,
    inputVatRecoverableGoods: true,
    inputVatRecoverableServices: false,
    smallCompanyTurnoverThreshold: "25000000.00",
    smallCompanyFixedAssetsThreshold: null,
    mediumCompanyTurnoverThreshold: "100000000.00",
    mediumCitRate: "0.2000",
    standardCitRate: "0.3000",
    tertiaryEducationTaxRate: "0.0300",
    developmentLevyRate: "0.0000",
    methodologyNotes:
      "Illustrative pre-2026 regime assumptions: CITA tiers (<= NGN 25M: 0% CIT; > NGN 25M-100M: 20% CIT; > NGN 100M: 30% CIT) plus 3% Tertiary Education Tax; 7.5% VAT recoverable on qualifying goods for resale only, with service input VAT absorbed into operating costs. Applied to management PBT as an illustrative estimate—not statutory assessable profit.",
  },
  {
    regimeCode: "NTA_2025",
    profileName: "Nigeria Tax Act 2025 Regime (Effective 2026-01-01)",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    vatRate: "0.0750",
    vatInclusivePricing: true,
    inputVatRecoverableGoods: true,
    inputVatRecoverableServices: true,
    smallCompanyTurnoverThreshold: "100000000.00",
    smallCompanyFixedAssetsThreshold: "250000000.00",
    mediumCompanyTurnoverThreshold: null,
    mediumCitRate: null,
    standardCitRate: "0.3000",
    tertiaryEducationTaxRate: "0.0000",
    developmentLevyRate: "0.0400",
    methodologyNotes:
      "Illustrative Nigeria Tax Act 2025 assumptions effective 2026-01-01: small-company exemption (0% CIT, 0% Development Levy) requires annual turnover <= NGN 100M AND fixed assets <= NGN 250M; companies above thresholds apply 30% CIT plus 4% Development Levy (25% rate not activated). 7.5% input VAT recoverable on qualifying goods and documented services tied to taxable supplies. Applied to management PBT as an illustrative estimate—not statutory assessable profit.",
  },
];

export interface MarketingChannelSeedDef {
  slug: string;
  name: string;
  isPaidChannel: boolean;
  hasValidVatInvoiceRate: number; // share of spend backed by valid VAT tax invoice
}

export const MARKETING_CHANNELS: readonly MarketingChannelSeedDef[] = [
  { slug: "meta_ads", name: "Meta & Instagram Ads", isPaidChannel: true, hasValidVatInvoiceRate: 0.72 },
  { slug: "tiktok_ads", name: "TikTok Ads", isPaidChannel: true, hasValidVatInvoiceRate: 0.45 },
  { slug: "google_search", name: "Google Search Ads", isPaidChannel: true, hasValidVatInvoiceRate: 0.80 },
  { slug: "influencer", name: "Creator & Influencer Partnerships", isPaidChannel: true, hasValidVatInvoiceRate: 0.40 },
  { slug: "email_sms", name: "Email & SMS Retention", isPaidChannel: true, hasValidVatInvoiceRate: 0.90 },
  { slug: "organic_direct", name: "Organic & Direct", isPaidChannel: false, hasValidVatInvoiceRate: 0.0 },
];

export interface MarketingCampaignSeedDef {
  campaignCode: string;
  channelSlug: string;
  name: string;
  objective: string;
  startDate: string;
  endDate: string | null;
  status: "active" | "completed" | "paused";
  dailySpendMinNgn: number;
  dailySpendMaxNgn: number;
  attributionWeight: number;
  roasBias: "strong" | "normal" | "weak";
}

/** 18 campaigns spanning Dec 2024 – Nov 2026 across paid channels. */
export const MARKETING_CAMPAIGNS: readonly MarketingCampaignSeedDef[] = [
  {
    campaignCode: "CMP-24-META-DETTY",
    channelSlug: "meta_ads",
    name: "Detty December Tailored & Senator Drop",
    objective: "Seasonal Launch",
    startDate: "2024-12-01",
    endDate: "2025-01-10",
    status: "completed",
    dailySpendMinNgn: 48000,
    dailySpendMaxNgn: 82000,
    attributionWeight: 18,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-24-GOOG-BRAND",
    channelSlug: "google_search",
    name: "Nigeria Menswear Brand & Core Search",
    objective: "Prospecting",
    startDate: "2024-12-01",
    endDate: "2025-11-30",
    status: "completed",
    dailySpendMinNgn: 17000,
    dailySpendMaxNgn: 28000,
    attributionWeight: 10,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-25-META-CORE",
    channelSlug: "meta_ads",
    name: "Lagos & Abuja Executive Wardrobe Evergreen",
    objective: "Prospecting",
    startDate: "2025-01-11",
    endDate: "2025-11-30",
    status: "completed",
    dailySpendMinNgn: 29000,
    dailySpendMaxNgn: 44000,
    attributionWeight: 14,
    roasBias: "normal",
  },
  {
    campaignCode: "CMP-25-TIK-REELS",
    channelSlug: "tiktok_ads",
    name: "Harmattan & Linen Try-On Reels",
    objective: "Prospecting",
    startDate: "2025-01-15",
    endDate: "2025-06-30",
    status: "completed",
    dailySpendMinNgn: 19000,
    dailySpendMaxNgn: 32000,
    attributionWeight: 7,
    roasBias: "normal",
  },
  {
    campaignCode: "CMP-25-INF-EID",
    channelSlug: "influencer",
    name: "Eid Ceremonial Agbada Creator Capsule",
    objective: "Seasonal Launch",
    startDate: "2025-03-01",
    endDate: "2025-04-20",
    status: "completed",
    dailySpendMinNgn: 40000,
    dailySpendMaxNgn: 63000,
    attributionWeight: 13,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-25-MAIL-VIP",
    channelSlug: "email_sms",
    name: "Repeat Collector Early Access Flows",
    objective: "Retargeting",
    startDate: "2024-12-01",
    endDate: "2025-11-30",
    status: "completed",
    dailySpendMinNgn: 5000,
    dailySpendMaxNgn: 8200,
    attributionWeight: 9,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-25-TIK-BROAD",
    channelSlug: "tiktok_ads",
    name: "Nationwide Broad Awareness Burst (2025)",
    objective: "Prospecting",
    startDate: "2025-07-01",
    endDate: "2025-10-31",
    status: "completed",
    dailySpendMinNgn: 36000,
    dailySpendMaxNgn: 54000,
    attributionWeight: 3,
    roasBias: "weak",
  },
  {
    campaignCode: "CMP-25-INF-WED",
    channelSlug: "influencer",
    name: "Wedding Guest & Groom Styling Series",
    objective: "Seasonal Launch",
    startDate: "2025-05-01",
    endDate: "2025-09-30",
    status: "completed",
    dailySpendMinNgn: 22000,
    dailySpendMaxNgn: 35000,
    attributionWeight: 8,
    roasBias: "normal",
  },
  {
    campaignCode: "CMP-25-META-RET",
    channelSlug: "meta_ads",
    name: "Dynamic Cart & Lookbook Retargeting",
    objective: "Retargeting",
    startDate: "2025-04-01",
    endDate: "2025-11-30",
    status: "completed",
    dailySpendMinNgn: 12500,
    dailySpendMaxNgn: 20500,
    attributionWeight: 11,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-25-META-DETTY2",
    channelSlug: "meta_ads",
    name: "Detty December 2025 Black Tie & Ceremonial",
    objective: "Seasonal Launch",
    startDate: "2025-11-15",
    endDate: "2026-01-12",
    status: "completed",
    dailySpendMinNgn: 60000,
    dailySpendMaxNgn: 96000,
    attributionWeight: 20,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-26-GOOG-CORE",
    channelSlug: "google_search",
    name: "High-Intent Menswear Search 2026",
    objective: "Prospecting",
    startDate: "2025-12-01",
    endDate: null,
    status: "active",
    dailySpendMinNgn: 21500,
    dailySpendMaxNgn: 35000,
    attributionWeight: 12,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-26-META-EXEC",
    channelSlug: "meta_ads",
    name: "Executive Tailored & Footwear Scaling",
    objective: "Prospecting",
    startDate: "2026-01-13",
    endDate: null,
    status: "active",
    dailySpendMinNgn: 35000,
    dailySpendMaxNgn: 54000,
    attributionWeight: 16,
    roasBias: "normal",
  },
  {
    campaignCode: "CMP-26-MAIL-CLUB",
    channelSlug: "email_sms",
    name: "Monarch Guild SMS & Email Drops 2026",
    objective: "Retargeting",
    startDate: "2025-12-01",
    endDate: null,
    status: "active",
    dailySpendMinNgn: 6300,
    dailySpendMaxNgn: 9800,
    attributionWeight: 11,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-26-INF-EID",
    channelSlug: "influencer",
    name: "Eid 2026 Artisanal Kaftan Showcase",
    objective: "Seasonal Launch",
    startDate: "2026-02-20",
    endDate: "2026-04-15",
    status: "completed",
    dailySpendMinNgn: 42000,
    dailySpendMaxNgn: 67000,
    attributionWeight: 14,
    roasBias: "strong",
  },
  {
    campaignCode: "CMP-26-TIK-COMMUTE",
    channelSlug: "tiktok_ads",
    name: "Commuter Series Short-Form Video",
    objective: "Prospecting",
    startDate: "2026-02-01",
    endDate: "2026-08-31",
    status: "completed",
    dailySpendMinNgn: 24500,
    dailySpendMaxNgn: 39000,
    attributionWeight: 7,
    roasBias: "normal",
  },
  {
    campaignCode: "CMP-26-TIK-BROAD",
    channelSlug: "tiktok_ads",
    name: "Q4 Broad Upper-Funnel Reach Test",
    objective: "Prospecting",
    startDate: "2026-09-01",
    endDate: null,
    status: "active",
    dailySpendMinNgn: 44000,
    dailySpendMaxNgn: 62000,
    attributionWeight: 3,
    roasBias: "weak",
  },
  {
    campaignCode: "CMP-26-INF-LAGOS",
    channelSlug: "influencer",
    name: "Lagos & Abuja Style Collective 2026",
    objective: "Seasonal Launch",
    startDate: "2026-05-15",
    endDate: null,
    status: "active",
    dailySpendMinNgn: 25000,
    dailySpendMaxNgn: 41000,
    attributionWeight: 9,
    roasBias: "normal",
  },
  {
    campaignCode: "CMP-26-META-BFCM",
    channelSlug: "meta_ads",
    name: "November Anniversary & Early Festive Sale",
    objective: "Retargeting",
    startDate: "2026-11-01",
    endDate: null,
    status: "active",
    dailySpendMinNgn: 65000,
    dailySpendMaxNgn: 94000,
    attributionWeight: 19,
    roasBias: "strong",
  },
];

export interface ExpenseCategorySeedDef {
  code: string;
  name: string;
  pnlGroup:
    | "fulfillment_courier"
    | "payroll_operations"
    | "rent_utilities"
    | "software_platform"
    | "inventory_writeoff";
}

export const EXPENSE_CATEGORIES: readonly ExpenseCategorySeedDef[] = [
  { code: "COURIER_LAGOS", name: "Lagos Dispatch & Last-Mile Riders", pnlGroup: "fulfillment_courier" },
  { code: "COURIER_INTERSTATE", name: "Interstate Air & Express Courier", pnlGroup: "fulfillment_courier" },
  { code: "PAYROLL_OPS", name: "Staff Payroll & Operations Team", pnlGroup: "payroll_operations" },
  { code: "RENT_STUDIO", name: "Warehouse Rent, Power & Utilities", pnlGroup: "rent_utilities" },
  { code: "SOFTWARE_CLOUD", name: "Commerce Stack, Cloud & BI Software", pnlGroup: "software_platform" },
  { code: "WAREHOUSE_WRITEOFF", name: "Warehouse Stock Shrinkage & Write-Offs", pnlGroup: "inventory_writeoff" },
];
