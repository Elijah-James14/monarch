import {
  fetchMarketingChannelOptions,
  fetchProductCategoryOptions,
} from "@/lib/db/queries/reporting";
import { d, round2 } from "@/lib/finance/precision";
import type { AdapterExecutionContext } from "@/lib/ai/adapters/shared";
import type { ValidatedToolArgsMap } from "@/lib/ai/tool-schemas";

export async function executeGetDatasetContext(
  _args: ValidatedToolArgsMap["get_dataset_context"],
  execContext: AdapterExecutionContext
) {
  const ctx = execContext.datasetContext;
  const [categories, marketingChannels] = await Promise.all([
    fetchProductCategoryOptions(),
    fetchMarketingChannelOptions(),
  ]);

  return {
    businessName: ctx.businessName,
    currencyCode: ctx.currencyCode,
    timezone: ctx.timezone,
    earliestDate: ctx.earliestDate,
    asOfDate: ctx.asOfDate,
    assumedFixedAssetsValue: ctx.assumedFixedAssetsValue,
    taxProfiles: ctx.taxProfiles.map((tp) => ({
      regimeCode: tp.regimeCode,
      profileName: tp.profileName,
      effectiveFrom: tp.effectiveFrom,
      effectiveTo: tp.effectiveTo,
      vatRate: tp.vatRate,
      inputVatRecoverableServices: tp.inputVatRecoverableServices,
      smallCompanyTurnoverThreshold: tp.smallCompanyTurnoverThreshold,
      smallCompanyFixedAssetsThreshold: tp.smallCompanyFixedAssetsThreshold,
      standardCitRate: tp.standardCitRate,
      tertiaryEducationTaxRate: tp.tertiaryEducationTaxRate,
      developmentLevyRate: tp.developmentLevyRate,
    })),
    categories: categories.map((c) => ({
      slug: c.slug,
      name: c.name,
      returnAlertThresholdPct: round2(d(c.return_alert_threshold).mul(100)).toFixed(2),
    })),
    marketingChannels: marketingChannels.map((ch) => ({
      slug: ch.slug,
      name: ch.name,
      isPaidChannel: ch.is_paid_channel,
    })),
  };
}
