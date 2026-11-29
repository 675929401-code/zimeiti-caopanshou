export type GuardMatchMode = "exact" | "contains";
export type GuardRuleMode = "observe" | "block";
export type GuardReviewState = "pending" | "confirmed" | "false_positive";

export const GUARD_IMPORT_LIMIT = 300;
export const GUARD_TEXT_BYTES = 64 * 1024;
export const GUARD_RULE_COLUMNS = "id,keyword,risk_level,is_enabled,category,description,match_mode,decision_mode,updated_at";

export interface PromptGuardRule {
  id: string;
  keyword: string;
  risk_level: "high" | "medium";
  is_enabled: boolean;
  category: string;
  description: string | null;
  match_mode: GuardMatchMode;
  decision_mode: GuardRuleMode | "legacy";
  updated_at: string;
}

export function normalizeGuardText(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

export function parseGuardKeyword(value: unknown): string {
  if (typeof value !== "string" || /[\p{Cc}\p{Cf}]/u.test(value)) throw new Error("词条须为单行文字");
  const trimmed = value.normalize("NFKC").trim();
  if (!trimmed || Array.from(trimmed).length > 80) throw new Error("词条长度须在 1 到 80 字之间");
  return trimmed;
}

export function parseGuardImport(text: unknown) {
  if (typeof text !== "string" || new TextEncoder().encode(text).byteLength > GUARD_TEXT_BYTES) {
    throw new Error("请选择 64 KB 以内的 UTF-8 文本");
  }
  const lines = text.replace(/^\uFEFF/u, "").split(/\r\n?|\n/u);
  const keywords: string[] = [];
  const invalidLines: number[] = [];
  const seen = new Set<string>();
  let duplicateLines = 0;
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      const keyword = parseGuardKeyword(line);
      const key = normalizeGuardText(keyword);
      if (seen.has(key)) { duplicateLines++; continue; }
      seen.add(key);
      keywords.push(keyword);
    } catch {
      invalidLines.push(index + 1);
    }
    if (keywords.length + invalidLines.length > GUARD_IMPORT_LIMIT) throw new Error("每批最多处理 300 条");
  }
  return { keywords, duplicates: duplicateLines, invalidLines };
}

export function guardRuleMatches(normalizedMessage: string, rule: Pick<PromptGuardRule, "keyword" | "match_mode">) {
  const key = normalizeGuardText(rule.keyword);
  return Boolean(key && (rule.match_mode === "exact" ? normalizedMessage === key : normalizedMessage.includes(key)));
}

export function canBlockWithRule(keyword: string, match: GuardMatchMode) {
  return match === "exact" || Array.from(normalizeGuardText(keyword)).length >= 4;
}
