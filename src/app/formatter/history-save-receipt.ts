export const FORMATTER_OPERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export type FormatterRecord = {
  id: string;
  title: string | null;
  original_text?: string;
  result_text?: string;
  char_count: number;
  line_count: number;
  created_at: string;
};

export function readFormatterRecord(value: unknown): FormatterRecord | null {
  if (value === null || typeof value !== "object") return null;
  const row = value as Partial<FormatterRecord>;
  if (typeof row.id !== "string" || !RECORD_ID.test(row.id)
    || (row.title !== null && typeof row.title !== "string")
    || !Number.isInteger(row.char_count) || !Number.isInteger(row.line_count)
    || typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at))) return null;
  return row as FormatterRecord;
}
