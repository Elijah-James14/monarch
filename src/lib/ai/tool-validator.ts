import type { DatasetDateBounds } from "@/lib/finance/period";
import {
  AI_MAX_LIST_LIMIT,
  AI_MAX_STATES_LIMIT,
  type AuthorizedToolName,
  type ValidatedToolArgsMap,
} from "@/lib/ai/tool-schemas";
import {
  TOOL_REGISTRY,
  type RegisteredToolDefinition,
} from "@/lib/ai/tools";

export type ToolValidationErrorCode = "TOOL_UNKNOWN" | "TOOL_VALIDATION_ERROR";

export type ToolValidationSuccess<K extends AuthorizedToolName = AuthorizedToolName> = {
  ok: true;
  toolName: K;
  def: RegisteredToolDefinition<K>;
  validatedArgs: ValidatedToolArgsMap[K];
  clampApplied: boolean;
  clampNotices: string[];
};

export type AnyToolValidationSuccess = {
  [K in AuthorizedToolName]: ToolValidationSuccess<K>;
}[AuthorizedToolName];

export type ToolValidationFailure = {
  ok: false;
  toolName: string;
  errorCode: ToolValidationErrorCode;
  errorMessage: string;
};

export type ToolValidationResult = AnyToolValidationSuccess | ToolValidationFailure;

function clampSingleDate(
  dateStr: string,
  fieldLabel: string,
  bounds: DatasetDateBounds,
  notices: string[]
): string {
  if (dateStr < bounds.earliestDate) {
    notices.push(
      `${fieldLabel} (${dateStr}) clamped forward to dataset earliest date (${bounds.earliestDate}).`
    );
    return bounds.earliestDate;
  }
  if (dateStr > bounds.asOfDate) {
    notices.push(
      `${fieldLabel} (${dateStr}) clamped back to dataset as_of_date (${bounds.asOfDate}).`
    );
    return bounds.asOfDate;
  }
  return dateStr;
}

function clampDatePair(
  start: string,
  end: string,
  startLabel: string,
  endLabel: string,
  bounds: DatasetDateBounds,
  notices: string[]
): { startDate: string; endDate: string } {
  const cStart = clampSingleDate(start, startLabel, bounds, notices);
  const cEnd = clampSingleDate(end, endLabel, bounds, notices);
  if (cStart > cEnd) {
    notices.push(
      `Inverted date range (${startLabel}=${cStart} > ${endLabel}=${cEnd}) swapped into chronological order.`
    );
    return { startDate: cEnd, endDate: cStart };
  }
  return { startDate: cStart, endDate: cEnd };
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  if (typeof val !== "object" || val === null || Array.isArray(val)) {
    return false;
  }
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

/**
 * Strictly validates a model-proposed tool invocation against the allowlisted registry
 * and Zod schemas, clamping out-of-range dates and upper-bound limits safely.
 */
export function validateAndClampToolCall(
  rawToolName: unknown,
  rawArgs: unknown,
  bounds: DatasetDateBounds
): ToolValidationResult {
  if (typeof rawToolName !== "string" || rawToolName.trim().length === 0) {
    return {
      ok: false,
      toolName: String(rawToolName ?? ""),
      errorCode: "TOOL_UNKNOWN",
      errorMessage: "Tool name must be a non-empty allowlisted identifier.",
    };
  }

  const normalizedName = rawToolName.trim();
  const def = TOOL_REGISTRY.get(normalizedName as AuthorizedToolName);
  if (!def) {
    return {
      ok: false,
      toolName: normalizedName,
      errorCode: "TOOL_UNKNOWN",
      errorMessage: `Tool "${normalizedName}" is not registered in MONARCH's read-only allowlist.`,
    };
  }

  const candidateArgs = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  if (!isPlainRecord(candidateArgs)) {
    return {
      ok: false,
      toolName: def.name,
      errorCode: "TOOL_VALIDATION_ERROR",
      errorMessage: "Tool arguments must be a plain JSON object.",
    };
  }

  const parsed = def.schema.safeParse(candidateArgs);
  if (!parsed.success) {
    const summary = parsed.error.issues
      .slice(0, 3)
      .map((issue) => {
        const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
        return `${path}${issue.message}`;
      })
      .join("; ");
    return {
      ok: false,
      toolName: def.name,
      errorCode: "TOOL_VALIDATION_ERROR",
      errorMessage: summary || "Tool arguments failed schema validation.",
    };
  }

  const clampNotices: string[] = [];
  const data = { ...(parsed.data as Record<string, unknown>) };

  // Clamp optional custom date pair (start_date, end_date) when present
  if (typeof data.start_date === "string" && typeof data.end_date === "string") {
    const pair = clampDatePair(
      data.start_date,
      data.end_date,
      "start_date",
      "end_date",
      bounds,
      clampNotices
    );
    data.start_date = pair.startDate;
    data.end_date = pair.endDate;
  } else if (typeof data.start_date === "string") {
    data.start_date = clampSingleDate(data.start_date, "start_date", bounds, clampNotices);
  } else if (typeof data.end_date === "string") {
    data.end_date = clampSingleDate(data.end_date, "end_date", bounds, clampNotices);
  }

  // Clamp compare_reporting_periods arbitrary window date pairs
  if (
    typeof data.primary_start_date === "string" &&
    typeof data.primary_end_date === "string"
  ) {
    const pPair = clampDatePair(
      data.primary_start_date,
      data.primary_end_date,
      "primary_start_date",
      "primary_end_date",
      bounds,
      clampNotices
    );
    data.primary_start_date = pPair.startDate;
    data.primary_end_date = pPair.endDate;
  }
  if (
    typeof data.baseline_start_date === "string" &&
    typeof data.baseline_end_date === "string"
  ) {
    const bPair = clampDatePair(
      data.baseline_start_date,
      data.baseline_end_date,
      "baseline_start_date",
      "baseline_end_date",
      bounds,
      clampNotices
    );
    data.baseline_start_date = bPair.startDate;
    data.baseline_end_date = bPair.endDate;
  }

  // Clamp upper-bound list limits safely within token budget
  if (typeof data.limit === "number" && data.limit > AI_MAX_LIST_LIMIT) {
    clampNotices.push(
      `limit (${data.limit}) clamped to maximum safe bound (${AI_MAX_LIST_LIMIT}).`
    );
    data.limit = AI_MAX_LIST_LIMIT;
  }

  if (typeof data.state_limit === "number" && data.state_limit > AI_MAX_STATES_LIMIT) {
    clampNotices.push(
      `state_limit (${data.state_limit}) clamped to maximum safe bound (${AI_MAX_STATES_LIMIT}).`
    );
    data.state_limit = AI_MAX_STATES_LIMIT;
  }

  return {
    ok: true,
    toolName: def.name,
    def,
    validatedArgs: data as ValidatedToolArgsMap[typeof def.name],
    clampApplied: clampNotices.length > 0,
    clampNotices,
  } as AnyToolValidationSuccess;
}
