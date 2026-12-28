import { cache } from "react";
import { hasPublicSupabaseEnv } from "@/lib/config/env";
import { fetchDatasetContext } from "@/lib/db/queries/reporting";

export interface WorkspaceMetadata {
  connected: boolean;
  businessName: string;
  currencyCode: string;
  timezone: string;
  earliestDate: string | null;
  asOfDate: string | null;
  seedVersion: string | null;
}

const FALLBACK_METADATA: WorkspaceMetadata = {
  connected: false,
  businessName: "MONARCH MENSWEAR",
  currencyCode: "NGN",
  timezone: "Africa/Lagos",
  earliestDate: null,
  asOfDate: null,
  seedVersion: null,
};

/**
 * Retrieves strictly non-sensitive dataset configuration metadata via the public
 * read-only Supabase anon client, deduplicated per server render with React.cache().
 */
export const getWorkspaceMetadata = cache(async (): Promise<WorkspaceMetadata> => {
  if (!hasPublicSupabaseEnv()) {
    return FALLBACK_METADATA;
  }
  try {
    const context = await fetchDatasetContext();
    return {
      connected: true,
      businessName: context.businessName,
      currencyCode: context.currencyCode,
      timezone: context.timezone,
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
      seedVersion: context.seedVersion,
    };
  } catch {
    return FALLBACK_METADATA;
  }
});
