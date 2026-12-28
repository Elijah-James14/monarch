import type { AnalystToolProvenance } from "@/lib/analyst/analyst-contract";
import { fetchDatasetContext, type DatasetContextInfo } from "@/lib/db/queries/reporting";
import type { AdapterExecutionContext } from "@/lib/ai/adapters/shared";
import type { AuthorizedToolName } from "@/lib/ai/tool-schemas";
import {
  validateAndClampToolCall,
  type ToolValidationSuccess,
} from "@/lib/ai/tool-validator";

export const DISPATCHER_DEFAULT_LIMITS = {
  maxRounds: 4,
  maxUniqueCallsPerTurn: 8,
  maxParallelCallsPerRound: 4,
  perToolTimeoutMs: 8000,
} as const;

export interface DispatcherLimitsConfig {
  maxRounds: number;
  maxUniqueCallsPerTurn: number;
  maxParallelCallsPerRound: number;
  perToolTimeoutMs: number;
}

export interface RequestedToolCall {
  name: unknown;
  args: unknown;
}

export interface DispatchedToolOutcome {
  sequenceNo: number;
  toolName: string;
  validatedArgsJson: Record<string, unknown>;
  succeeded: boolean;
  deduplicated: boolean;
  clampApplied: boolean;
  executionMs: number;
  resultPayload: unknown;
  errorCode: string | null;
  errorMessage: string | null;
  routeHref?: string;
}

export type ToolExecutorOverride = (
  toolName: AuthorizedToolName,
  args: Record<string, unknown>,
  execContext: AdapterExecutionContext
) => Promise<unknown>;

function canonicalStableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStableJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStableJson(obj[k])}`).join(",")}}`;
}

function scrubUnsafeErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) {
    return "Tool execution failed cleanly without completing the request.";
  }
  const scrubbed = err.message
    .replace(/:\/\/([^:@\s]+):([^@\s]+)@/g, "://$1:***@")
    .replace(/\b(sb_secret_|AIza)[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]")
    .slice(0, 180);

  if (
    /password|secret|token|supabase|postgres|ECONN|ENOTFOUND|syntax error|permission denied/i.test(
      scrubbed
    )
  ) {
    return "Unable to retrieve deterministic ledger telemetry for this tool call.";
  }
  return scrubbed || "Deterministic query execution failed.";
}

async function runWithTimeout<T>(
  work: () => Promise<T>,
  timeoutMs: number
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("MONARCH_TOOL_TIMEOUT"));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Bounded read-only dispatcher enforcing round, concurrency, total call, timeout,
 * validation, clamping, and in-turn deduplication rules before invoking any BI adapter.
 */
export class ToolExecutionDispatcher {
  private readonly limits: DispatcherLimitsConfig;
  private readonly loadDatasetContext: () => Promise<DatasetContextInfo>;
  private readonly executorOverride?: ToolExecutorOverride;

  private roundsExecuted = 0;
  private uniqueExecutions = 0;
  private nextSequenceNo = 1;
  private cachedDatasetContext: DatasetContextInfo | null = null;
  private readonly inTurnCache = new Map<string, { payload: unknown; routeHref?: string }>();
  private readonly provenance: AnalystToolProvenance[] = [];

  constructor(options?: {
    limits?: Partial<DispatcherLimitsConfig>;
    datasetContext?: DatasetContextInfo;
    loadDatasetContext?: () => Promise<DatasetContextInfo>;
    executorOverride?: ToolExecutorOverride;
  }) {
    this.limits = {
      maxRounds: options?.limits?.maxRounds ?? DISPATCHER_DEFAULT_LIMITS.maxRounds,
      maxUniqueCallsPerTurn:
        options?.limits?.maxUniqueCallsPerTurn ?? DISPATCHER_DEFAULT_LIMITS.maxUniqueCallsPerTurn,
      maxParallelCallsPerRound:
        options?.limits?.maxParallelCallsPerRound ??
        DISPATCHER_DEFAULT_LIMITS.maxParallelCallsPerRound,
      perToolTimeoutMs:
        options?.limits?.perToolTimeoutMs ?? DISPATCHER_DEFAULT_LIMITS.perToolTimeoutMs,
    };
    this.cachedDatasetContext = options?.datasetContext ?? null;
    this.loadDatasetContext = options?.loadDatasetContext ?? fetchDatasetContext;
    this.executorOverride = options?.executorOverride;
  }

  getStats() {
    return {
      roundsExecuted: this.roundsExecuted,
      uniqueExecutions: this.uniqueExecutions,
      totalRecordsLogged: this.provenance.length,
    };
  }

  getProvenance(): AnalystToolProvenance[] {
    return [...this.provenance]
      .sort((a, b) => a.sequenceNo - b.sequenceNo)
      .map((entry) => ({ ...entry }));
  }

  private async ensureDatasetContext(): Promise<DatasetContextInfo> {
    if (!this.cachedDatasetContext) {
      this.cachedDatasetContext = await this.loadDatasetContext();
    }
    return this.cachedDatasetContext;
  }

  private recordProvenance(entry: AnalystToolProvenance): void {
    this.provenance.push(entry);
  }

  async executeRound(
    requestedCalls: readonly RequestedToolCall[]
  ): Promise<DispatchedToolOutcome[]> {
    this.roundsExecuted += 1;

    if (requestedCalls.length === 0) {
      return [];
    }

    const roundNumber = this.roundsExecuted;
    if (roundNumber > this.limits.maxRounds) {
      return requestedCalls.map((call) => {
        const seq = this.nextSequenceNo++;
        const toolName =
          typeof call.name === "string" && call.name.trim() ? call.name.trim() : "unknown";
        const msg = `Investigation round limit (${this.limits.maxRounds}) reached; proceed with synthesis from collected evidence.`;
        this.recordProvenance({
          sequenceNo: seq,
          toolName,
          validatedArgsJson: {},
          executionMs: 0,
          succeeded: false,
          errorCode: "MAX_ROUNDS_EXCEEDED",
        });
        return {
          sequenceNo: seq,
          toolName,
          validatedArgsJson: {},
          succeeded: false,
          deduplicated: false,
          clampApplied: false,
          executionMs: 0,
          resultPayload: { error: "MAX_ROUNDS_EXCEEDED", message: msg },
          errorCode: "MAX_ROUNDS_EXCEEDED",
          errorMessage: msg,
        };
      });
    }

    const datasetContext = await this.ensureDatasetContext();
    const bounds = {
      earliestDate: datasetContext.earliestDate,
      asOfDate: datasetContext.asOfDate,
    };

    const outcomes: DispatchedToolOutcome[] = new Array(requestedCalls.length);
    let freshDispatchedInRound = 0;

    type PendingDispatch = {
      index: number;
      seq: number;
      cacheKey: string;
      validation: ToolValidationSuccess;
    };
    const pendingToRun: PendingDispatch[] = [];
    const sameRoundInFlight = new Map<string, Promise<unknown>>();

    for (let i = 0; i < requestedCalls.length; i += 1) {
      const req = requestedCalls[i]!;
      const seq = this.nextSequenceNo++;
      const validation = validateAndClampToolCall(req.name, req.args, bounds);

      if (!validation.ok) {
        this.recordProvenance({
          sequenceNo: seq,
          toolName: validation.toolName || "unknown",
          validatedArgsJson: {},
          executionMs: 0,
          succeeded: false,
          errorCode: validation.errorCode,
        });
        outcomes[i] = {
          sequenceNo: seq,
          toolName: validation.toolName || "unknown",
          validatedArgsJson: {},
          succeeded: false,
          deduplicated: false,
          clampApplied: false,
          executionMs: 0,
          resultPayload: {
            error: validation.errorCode,
            message: validation.errorMessage,
          },
          errorCode: validation.errorCode,
          errorMessage: validation.errorMessage,
        };
        continue;
      }

      const validatedArgsJson = validation.validatedArgs as Record<string, unknown>;
      const cacheKey = `${validation.toolName}:${canonicalStableJson(validatedArgsJson)}`;

      // Check existing completed cache across prior rounds
      const priorCached = this.inTurnCache.get(cacheKey);
      if (priorCached) {
        this.recordProvenance({
          sequenceNo: seq,
          toolName: validation.toolName,
          validatedArgsJson,
          executionMs: 0,
          succeeded: true,
          routeHref: priorCached.routeHref,
        });
        outcomes[i] = {
          sequenceNo: seq,
          toolName: validation.toolName,
          validatedArgsJson,
          succeeded: true,
          deduplicated: true,
          clampApplied: validation.clampApplied,
          executionMs: 0,
          resultPayload: priorCached.payload,
          errorCode: null,
          errorMessage: null,
          routeHref: priorCached.routeHref,
        };
        continue;
      }

      // Check if an identical call is already queued in this exact round
      if (pendingToRun.some((p) => p.cacheKey === cacheKey)) {
        pendingToRun.push({ index: i, seq, cacheKey, validation });
        continue;
      }

      // Enforce per-round concurrency limit before charging unique turn budget
      if (freshDispatchedInRound >= this.limits.maxParallelCallsPerRound) {
        const msg = `Parallel round limit (${this.limits.maxParallelCallsPerRound} calls/round) exceeded; issue follow-up calls in the next round if still needed.`;
        this.recordProvenance({
          sequenceNo: seq,
          toolName: validation.toolName,
          validatedArgsJson,
          executionMs: 0,
          succeeded: false,
          errorCode: "PARALLEL_LIMIT_EXCEEDED",
          routeHref: validation.def.routeHref,
        });
        outcomes[i] = {
          sequenceNo: seq,
          toolName: validation.toolName,
          validatedArgsJson,
          succeeded: false,
          deduplicated: false,
          clampApplied: validation.clampApplied,
          executionMs: 0,
          resultPayload: { error: "PARALLEL_LIMIT_EXCEEDED", message: msg },
          errorCode: "PARALLEL_LIMIT_EXCEEDED",
          errorMessage: msg,
          routeHref: validation.def.routeHref,
        };
        continue;
      }

      // Enforce total unique execution cap per turn
      if (this.uniqueExecutions >= this.limits.maxUniqueCallsPerTurn) {
        const msg = `Turn tool budget (${this.limits.maxUniqueCallsPerTurn} unique calls) reached; synthesize using verified evidence gathered so far.`;
        this.recordProvenance({
          sequenceNo: seq,
          toolName: validation.toolName,
          validatedArgsJson,
          executionMs: 0,
          succeeded: false,
          errorCode: "TOOL_BUDGET_EXCEEDED",
          routeHref: validation.def.routeHref,
        });
        outcomes[i] = {
          sequenceNo: seq,
          toolName: validation.toolName,
          validatedArgsJson,
          succeeded: false,
          deduplicated: false,
          clampApplied: validation.clampApplied,
          executionMs: 0,
          resultPayload: { error: "TOOL_BUDGET_EXCEEDED", message: msg },
          errorCode: "TOOL_BUDGET_EXCEEDED",
          errorMessage: msg,
          routeHref: validation.def.routeHref,
        };
        continue;
      }

      freshDispatchedInRound += 1;
      this.uniqueExecutions += 1;
      pendingToRun.push({ index: i, seq, cacheKey, validation });
    }

    await Promise.all(
      pendingToRun.map(async (item) => {
        const { index, seq, cacheKey, validation } = item;
        const validatedArgsJson = validation.validatedArgs as Record<string, unknown>;
        const existingPromise = sameRoundInFlight.get(cacheKey);
        const isLeader = !existingPromise;

        const startedAt = Date.now();
        let runPromise = existingPromise;
        if (!runPromise) {
          const execContext: AdapterExecutionContext = {
            datasetContext,
            clampNotices: validation.clampNotices,
          };
          runPromise = runWithTimeout(
            async () =>
              this.executorOverride
                ? await this.executorOverride(
                    validation.toolName,
                    validatedArgsJson,
                    execContext
                  )
                : await validation.def.execute(
                    validation.validatedArgs as never,
                    execContext
                  ),
            this.limits.perToolTimeoutMs
          );
          sameRoundInFlight.set(cacheKey, runPromise);
        }

        try {
          const payload = await runPromise;
          const elapsed = isLeader ? Math.max(0, Date.now() - startedAt) : 0;
          if (isLeader) {
            this.inTurnCache.set(cacheKey, {
              payload,
              routeHref: validation.def.routeHref,
            });
          }
          this.recordProvenance({
            sequenceNo: seq,
            toolName: validation.toolName,
            validatedArgsJson,
            executionMs: elapsed,
            succeeded: true,
            routeHref: validation.def.routeHref,
          });
          outcomes[index] = {
            sequenceNo: seq,
            toolName: validation.toolName,
            validatedArgsJson,
            succeeded: true,
            deduplicated: !isLeader,
            clampApplied: validation.clampApplied,
            executionMs: elapsed,
            resultPayload: payload,
            errorCode: null,
            errorMessage: null,
            routeHref: validation.def.routeHref,
          };
        } catch (err) {
          const elapsed = Math.max(0, Date.now() - startedAt);
          const isTimeout =
            err instanceof Error && err.message === "MONARCH_TOOL_TIMEOUT";
          const errorCode = isTimeout ? "TOOL_TIMEOUT" : "TOOL_EXECUTION_ERROR";
          const safeMsg = isTimeout
            ? `Tool execution exceeded ${this.limits.perToolTimeoutMs}ms limit.`
            : scrubUnsafeErrorMessage(err);

          this.recordProvenance({
            sequenceNo: seq,
            toolName: validation.toolName,
            validatedArgsJson,
            executionMs: elapsed,
            succeeded: false,
            errorCode,
            routeHref: validation.def.routeHref,
          });
          outcomes[index] = {
            sequenceNo: seq,
            toolName: validation.toolName,
            validatedArgsJson,
            succeeded: false,
            deduplicated: false,
            clampApplied: validation.clampApplied,
            executionMs: elapsed,
            resultPayload: { error: errorCode, message: safeMsg },
            errorCode,
            errorMessage: safeMsg,
            routeHref: validation.def.routeHref,
          };
        }
      })
    );

    return outcomes;
  }
}
