import type { StreamableNarrativeSection } from "@/lib/ai/stream-events";

export interface StreamedTextDelta {
  section: StreamableNarrativeSection;
  delta: string;
}

const STREAMABLE_SECTIONS = new Set<StreamableNarrativeSection>([
  "directAnswer",
  "executiveSummary",
  "periodComparisonSummary",
  "interpretation",
]);

type ParserState =
  | "before_root"
  | "root_expect_key_or_end"
  | "in_key"
  | "expect_colon"
  | "before_value"
  | "in_target_string"
  | "in_ignored_string"
  | "in_primitive_value"
  | "in_nested_json"
  | "after_value"
  | "done";

/**
 * Incrementally extracts decoded UTF-8 text deltas from specific top-level string fields
 * (`directAnswer`, `executiveSummary`, `periodComparisonSummary`, `interpretation`)
 * as structured Gemini JSON arrives chunk-by-chunk, even across split JSON escapes.
 */
export class IncrementalNarrativeJsonExtractor {
  private state: ParserState = "before_root";
  private nestedDepth = 0;
  private nestedInString = false;
  private nestedEscaped = false;

  private keyBuf = "";
  private activeKey = "";
  private activeSection: StreamableNarrativeSection | null = null;

  private inEscape = false;
  private unicodeHexRemaining = 0;
  private unicodeHexBuf = "";
  private pendingHighSurrogate: number | null = null;

  reset(): void {
    this.state = "before_root";
    this.nestedDepth = 0;
    this.nestedInString = false;
    this.nestedEscaped = false;
    this.keyBuf = "";
    this.activeKey = "";
    this.activeSection = null;
    this.inEscape = false;
    this.unicodeHexRemaining = 0;
    this.unicodeHexBuf = "";
    this.pendingHighSurrogate = null;
  }

  feed(chunk: string): StreamedTextDelta[] {
    if (!chunk) return [];

    const out: StreamedTextDelta[] = [];
    const textBuffers = new Map<StreamableNarrativeSection, string>();

    const pushChar = (section: StreamableNarrativeSection, text: string) => {
      textBuffers.set(section, (textBuffers.get(section) ?? "") + text);
    };

    const flushPendingSurrogate = (section: StreamableNarrativeSection | null) => {
      if (this.pendingHighSurrogate !== null) {
        if (section) {
          pushChar(section, String.fromCharCode(this.pendingHighSurrogate));
        }
        this.pendingHighSurrogate = null;
      }
    };

    for (let i = 0; i < chunk.length; i += 1) {
      const ch = chunk[i]!;

      switch (this.state) {
        case "before_root": {
          if (ch === "{") {
            this.state = "root_expect_key_or_end";
          }
          break;
        }

        case "root_expect_key_or_end": {
          if (ch === "}") {
            this.state = "done";
          } else if (ch === '"') {
            this.keyBuf = "";
            this.inEscape = false;
            this.state = "in_key";
          }
          break;
        }

        case "in_key": {
          if (this.inEscape) {
            this.keyBuf += ch;
            this.inEscape = false;
          } else if (ch === "\\") {
            this.inEscape = true;
          } else if (ch === '"') {
            this.activeKey = this.keyBuf;
            this.state = "expect_colon";
          } else {
            this.keyBuf += ch;
          }
          break;
        }

        case "expect_colon": {
          if (ch === ":") {
            this.state = "before_value";
          }
          break;
        }

        case "before_value": {
          if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
            break;
          }
          if (ch === '"') {
            this.inEscape = false;
            this.unicodeHexRemaining = 0;
            this.unicodeHexBuf = "";
            this.pendingHighSurrogate = null;
            if (STREAMABLE_SECTIONS.has(this.activeKey as StreamableNarrativeSection)) {
              this.activeSection = this.activeKey as StreamableNarrativeSection;
              this.state = "in_target_string";
            } else {
              this.activeSection = null;
              this.state = "in_ignored_string";
            }
          } else if (ch === "{" || ch === "[") {
            this.nestedDepth = 1;
            this.nestedInString = false;
            this.nestedEscaped = false;
            this.state = "in_nested_json";
          } else {
            // null / boolean / number
            this.state = "in_primitive_value";
          }
          break;
        }

        case "in_target_string":
        case "in_ignored_string": {
          const section = this.activeSection;

          if (this.unicodeHexRemaining > 0) {
            this.unicodeHexBuf += ch;
            this.unicodeHexRemaining -= 1;
            if (this.unicodeHexRemaining === 0) {
              const code = Number.parseInt(this.unicodeHexBuf, 16);
              if (Number.isFinite(code)) {
                if (this.pendingHighSurrogate !== null) {
                  if (code >= 0xdc00 && code <= 0xdfff) {
                    const pair =
                      String.fromCharCode(this.pendingHighSurrogate) +
                      String.fromCharCode(code);
                    if (section) pushChar(section, pair);
                    this.pendingHighSurrogate = null;
                  } else {
                    flushPendingSurrogate(section);
                    if (code >= 0xd800 && code <= 0xdbff) {
                      this.pendingHighSurrogate = code;
                    } else if (section) {
                      pushChar(section, String.fromCharCode(code));
                    }
                  }
                } else if (code >= 0xd800 && code <= 0xdbff) {
                  this.pendingHighSurrogate = code;
                } else if (section) {
                  pushChar(section, String.fromCharCode(code));
                }
              }
              this.unicodeHexBuf = "";
            }
            break;
          }

          if (this.inEscape) {
            this.inEscape = false;
            flushPendingSurrogate(section);
            if (ch === "u") {
              this.unicodeHexRemaining = 4;
              this.unicodeHexBuf = "";
              break;
            }
            let decoded = ch;
            if (ch === "n") decoded = "\n";
            else if (ch === "r") decoded = "\r";
            else if (ch === "t") decoded = "\t";
            else if (ch === "b") decoded = "\b";
            else if (ch === "f") decoded = "\f";
            else if (ch === '"' || ch === "\\" || ch === "/") decoded = ch;
            if (section) pushChar(section, decoded);
            break;
          }

          if (ch === "\\") {
            this.inEscape = true;
            break;
          }

          if (ch === '"') {
            flushPendingSurrogate(section);
            this.activeSection = null;
            this.state = "after_value";
            break;
          }

          flushPendingSurrogate(section);
          if (section) pushChar(section, ch);
          break;
        }

        case "in_primitive_value": {
          if (ch === ",") {
            this.state = "root_expect_key_or_end";
          } else if (ch === "}") {
            this.state = "done";
          }
          break;
        }

        case "in_nested_json": {
          if (this.nestedInString) {
            if (this.nestedEscaped) {
              this.nestedEscaped = false;
            } else if (ch === "\\") {
              this.nestedEscaped = true;
            } else if (ch === '"') {
              this.nestedInString = false;
            }
            break;
          }

          if (ch === '"') {
            this.nestedInString = true;
          } else if (ch === "{" || ch === "[") {
            this.nestedDepth += 1;
          } else if (ch === "}" || ch === "]") {
            this.nestedDepth -= 1;
            if (this.nestedDepth <= 0) {
              this.state = "after_value";
            }
          }
          break;
        }

        case "after_value": {
          if (ch === ",") {
            this.state = "root_expect_key_or_end";
          } else if (ch === "}") {
            this.state = "done";
          }
          break;
        }

        case "done":
          break;
      }
    }

    for (const [section, delta] of textBuffers.entries()) {
      if (delta.length > 0) {
        out.push({ section, delta });
      }
    }
    return out;
  }
}
