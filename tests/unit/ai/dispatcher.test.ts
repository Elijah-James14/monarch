import { describe, expect, it, vi } from "vitest";
import type { DatasetContextInfo } from "../../../src/lib/db/queries/reporting";
import { ToolExecutionDispatcher } from "../../../src/lib/ai/dispatcher";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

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

describe("ToolExecutionDispatcher security, deduplication, and limits", () => {
  it("deduplicates identical calls both within a round and across rounds without re-executing", async () => {
    const executor = vi.fn(async (toolName: string, args: Record<string, unknown>) => ({
      toolName,
      echo: args.preset ?? null,
    }));

    const dispatcher = new ToolExecutionDispatcher({
      datasetContext: CTX,
      executorOverride: executor,
    });

    // Same tool + equivalent args requested twice in Round 1
    const r1 = await dispatcher.executeRound([
      { name: "get_business_overview", args: { preset: "latest_month" } },
      {
        name: "get_business_overview",
        args: { compare_mode: "pop", granularity: "monthly", preset: "latest_month" },
      },
    ]);

    expect(r1).toHaveLength(2);
    expect(r1[0]?.succeeded).toBe(true);
    expect(r1[0]?.deduplicated).toBe(false);
    expect(r1[1]?.succeeded).toBe(true);
    expect(r1[1]?.deduplicated).toBe(true);
    expect(executor).toHaveBeenCalledTimes(1);
    expect(dispatcher.getStats().uniqueExecutions).toBe(1);

    // Identical call repeated in Round 2 -> served from turn cache without executing
    const r2 = await dispatcher.executeRound([
      { name: "get_business_overview", args: { preset: "latest_month" } },
    ]);
    expect(r2[0]?.succeeded).toBe(true);
    expect(r2[0]?.deduplicated).toBe(true);
    expect(executor).toHaveBeenCalledTimes(1);
    expect(dispatcher.getStats().uniqueExecutions).toBe(1);
    expect(dispatcher.getProvenance().map((p) => p.sequenceNo)).toEqual([1, 2, 3]);
  });

  it("enforces maxParallelCallsPerRound (4), maxUniqueCallsPerTurn (8), and maxRounds (4)", async () => {
    const executor = vi.fn(async (toolName: string) => ({ toolName }));

    const dispatcher = new ToolExecutionDispatcher({
      datasetContext: CTX,
      executorOverride: executor,
    });

    // Round 1: 5 distinct calls -> 4 allowed in parallel, 5th blocked by PARALLEL_LIMIT_EXCEEDED
    const r1 = await dispatcher.executeRound([
      { name: "get_dataset_context", args: {} },
      { name: "get_business_overview", args: { preset: "latest_month" } },
      { name: "get_profit_and_loss", args: { preset: "latest_month" } },
      { name: "get_sales_analytics", args: { preset: "latest_month" } },
      { name: "get_risk_signals", args: { preset: "latest_month" } },
    ]);

    expect(r1.slice(0, 4).every((o) => o.succeeded)).toBe(true);
    expect(r1[4]?.succeeded).toBe(false);
    expect(r1[4]?.errorCode).toBe("PARALLEL_LIMIT_EXCEEDED");
    expect(executor).toHaveBeenCalledTimes(4);

    // Round 2: 4 more unique calls -> total reaches 8 (the per-turn ceiling)
    const r2 = await dispatcher.executeRound([
      { name: "get_risk_signals", args: { preset: "latest_month" } },
      { name: "get_inventory_health", args: { preset: "latest_month" } },
      { name: "get_product_profitability", args: { preset: "latest_month" } },
      { name: "get_marketing_performance", args: { preset: "latest_month" } },
    ]);
    expect(r2.every((o) => o.succeeded)).toBe(true);
    expect(dispatcher.getStats().uniqueExecutions).toBe(8);

    // Round 3: new unique call blocked by TOOL_BUDGET_EXCEEDED
    const r3 = await dispatcher.executeRound([
      { name: "get_campaign_contribution", args: { preset: "latest_month" } },
    ]);
    expect(r3[0]?.succeeded).toBe(false);
    expect(r3[0]?.errorCode).toBe("TOOL_BUDGET_EXCEEDED");

    // Round 4: consume final permitted round
    await dispatcher.executeRound([
      { name: "get_dataset_context", args: {} },
    ]);

    // Round 5: blocked strictly by MAX_ROUNDS_EXCEEDED
    const r5 = await dispatcher.executeRound([
      { name: "get_dataset_context", args: {} },
    ]);
    expect(r5[0]?.succeeded).toBe(false);
    expect(r5[0]?.errorCode).toBe("MAX_ROUNDS_EXCEEDED");
  });

  it("enforces per-tool timeouts and scrubs sensitive details from unexpected errors", async () => {
    const dispatcher = new ToolExecutionDispatcher({
      datasetContext: CTX,
      limits: { perToolTimeoutMs: 40 },
      executorOverride: async (toolName) => {
        if (toolName === "get_business_overview") {
          await new Promise((resolve) => setTimeout(resolve, 150));
          return { late: true };
        }
        throw new Error(
          "postgres://postgres:superSecretPass@db.example.co:5432 failed on sb_secret_abcd1234567890"
        );
      },
    });

    const res = await dispatcher.executeRound([
      { name: "get_business_overview", args: {} },
      { name: "get_risk_signals", args: {} },
    ]);

    expect(res[0]?.succeeded).toBe(false);
    expect(res[0]?.errorCode).toBe("TOOL_TIMEOUT");

    expect(res[1]?.succeeded).toBe(false);
    expect(res[1]?.errorCode).toBe("TOOL_EXECUTION_ERROR");
    expect(res[1]?.errorMessage).not.toContain("superSecretPass");
    expect(res[1]?.errorMessage).not.toContain("sb_secret_");
  });
});
