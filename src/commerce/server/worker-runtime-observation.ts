import { get, put } from './store';

type Worker = 'ordinary' | 'rolling';
type Values = Record<string, number | boolean>;
type Observation = {worker: Worker; recordedAt: number; values: Values};
const bucket = 'commerce-worker-settings';
const observations: Partial<Record<Worker, Observation>> = {};
const refreshMs = 15_000;

export function recordCommerceWorkerSettings(worker: Worker, values: Values) {
  const recordedAt = Date.now();
  const previous = observations[worker];
  if (previous && recordedAt - previous.recordedAt < refreshMs
    && Object.keys(values).every(key => values[key] === previous.values[key])) return;
  const observation = { worker, recordedAt, values };
  try { put(bucket, worker, 'system', observation); } catch { return; }
  observations[worker] = observation;
}

export function readCommerceWorkerSettings() {
  const now = Date.now();
  const rows = (['ordinary', 'rolling'] as const).map(worker => get<Observation>(bucket, worker, 'system'));
  return Object.fromEntries(rows.flatMap(row => row ? Object.entries(row.values).map(([key, value]) => [
    key, { value, worker: row.worker, recordedAt: row.recordedAt, recent: now - row.recordedAt <= 120_000 },
  ]) : []));
}
