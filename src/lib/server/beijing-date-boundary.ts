export function beijingDateBoundary(value: string | null, endExclusive = false) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const calendarDate = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(calendarDate) || value.startsWith("0000")
    || new Date(calendarDate).toISOString().slice(0, 10) !== value) return null;
  const timestamp = Date.parse(`${value}T00:00:00+08:00`);
  return new Date(timestamp + (endExclusive ? 24 * 60 * 60 * 1000 : 0)).toISOString();
}
