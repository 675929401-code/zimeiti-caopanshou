import type Database from 'better-sqlite3';

export type VoicePriceSnapshot = {
  name: string;
  modelId: string;
  resourceId: string;
  totalPrice: number;
  totalChars: number;
  costPrice: number;
  unit: string;
  profitMargin: number;
  isActive: number;
  updatedAt: number | string;
};

export type VoicePriceChange = {
  id: number;
  modelId: string;
  action: 'create' | 'update' | 'deactivate' | 'delete';
  changedAt: number;
  actorId: string;
  before: VoicePriceSnapshot | null;
  after: VoicePriceSnapshot | null;
};

type StoredPriceChange = Omit<VoicePriceChange, 'before' | 'after'> & {
  beforeSnapshot: string | null;
  afterSnapshot: string | null;
};

const pageSize = 20;

export function recordVoicePriceChange(
  db: Database.Database,
  entry: Omit<VoicePriceChange, 'id'>,
): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS VoicePriceHistory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      modelId TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('create','update','deactivate','delete')),
      changedAt INTEGER NOT NULL,
      actorId TEXT NOT NULL,
      beforeSnapshot TEXT,
      afterSnapshot TEXT,
      CHECK (beforeSnapshot IS NOT NULL OR afterSnapshot IS NOT NULL)
    )
  `);
  db.prepare(`
    INSERT INTO VoicePriceHistory
      (modelId,action,changedAt,actorId,beforeSnapshot,afterSnapshot)
    VALUES (?,?,?,?,?,?)
  `).run(
    entry.modelId, entry.action, entry.changedAt, entry.actorId,
    entry.before ? JSON.stringify(entry.before) : null,
    entry.after ? JSON.stringify(entry.after) : null,
  );
}

export function readVoicePriceHistory(db: Database.Database, beforeId: number | null) {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='VoicePriceHistory'").get();
  if (!exists) return { entries: [], nextBefore: null };
  const rows = (beforeId === null
    ? db.prepare('SELECT * FROM VoicePriceHistory ORDER BY id DESC LIMIT ?').all(pageSize + 1)
    : db.prepare('SELECT * FROM VoicePriceHistory WHERE id < ? ORDER BY id DESC LIMIT ?').all(beforeId, pageSize + 1)
  ) as StoredPriceChange[];
  const entries = rows.slice(0, pageSize).map(({ beforeSnapshot, afterSnapshot, ...entry }) => ({
    ...entry,
    before: beforeSnapshot ? JSON.parse(beforeSnapshot) as VoicePriceSnapshot : null,
    after: afterSnapshot ? JSON.parse(afterSnapshot) as VoicePriceSnapshot : null,
  }));
  return { entries, nextBefore: rows.length > pageSize ? entries[entries.length - 1].id : null };
}
