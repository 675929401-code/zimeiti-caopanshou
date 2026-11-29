export type RechargeLedgerWallet = "credits" | "cash";

export interface RechargeLedgerEntry {
  id: string;
  user_id: string;
  created_at: string | null;
  amount: number | string;
  balance_after: number | string;
  description: string | null;
  wallet: RechargeLedgerWallet;
}

export interface RechargeLedgerSource {
  count(): Promise<number>;
  read(start: number, limit: number): Promise<RechargeLedgerEntry[]>;
}

function exactTime(value: string | null): bigint | null {
  if (!value) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const fraction = /\d{2}:\d{2}:\d{2}\.(\d+)/u.exec(value)?.[1] || "";
  const remainingMicros = fraction.padEnd(6, "0").slice(3, 6);
  return BigInt(time) * BigInt(1_000) + BigInt(remainingMicros);
}

export function compareRechargeLedgerEntries(left: RechargeLedgerEntry, right: RechargeLedgerEntry) {
  const a = exactTime(left.created_at);
  const b = exactTime(right.created_at);
  if (a !== b) {
    if (a === null) return 1;
    if (b === null) return -1;
    return a > b ? -1 : 1;
  }
  if (left.wallet !== right.wallet) return left.wallet === "credits" ? -1 : 1;
  return left.id === right.id ? 0 : left.id > right.id ? -1 : 1;
}

async function readExact(source: RechargeLedgerSource, start: number, count: number) {
  if (count === 0) return [];
  const rows = await source.read(start, count);
  if (rows.length !== count) throw new Error("RECHARGE_LEDGER_PAGE_CHANGED");
  return rows;
}

/**
 * Find how much of a global offset comes from each wallet without loading the
 * skipped rows. The two input streams have identical descending time ordering
 * and a fixed wallet priority on ties.
 */
async function creditOffset(credits: RechargeLedgerSource, cash: RechargeLedgerSource, counts: [number, number], offset: number) {
  const [creditCount, cashCount] = counts;
  let lower = Math.max(0, offset - cashCount);
  let upper = Math.min(creditCount, offset);
  while (lower < upper) {
    const creditIndex = lower + Math.ceil((upper - lower) / 2);
    const cashIndex = offset - creditIndex;
    const [[creditBefore], [cashAfter]] = await Promise.all([
      readExact(credits, creditIndex - 1, 1),
      readExact(cash, cashIndex, 1),
    ]);
    if (compareRechargeLedgerEntries(creditBefore, cashAfter) <= 0) lower = creditIndex;
    else upper = creditIndex - 1;
  }
  return lower;
}

export async function readRechargeLedgerPage(
  sources: [RechargeLedgerSource, RechargeLedgerSource], page: number, limit: number,
) {
  const [credits, cash] = sources;
  const counts = await Promise.all([credits.count(), cash.count()]);
  const totalCount = counts[0] + counts[1];
  const offset = Math.min(totalCount, (page - 1) * limit);
  const firstCredit = await creditOffset(credits, cash, counts, offset);
  const firstCash = offset - firstCredit;
  const pages = await Promise.all([
    readExact(credits, firstCredit, Math.min(limit, counts[0] - firstCredit)),
    readExact(cash, firstCash, Math.min(limit, counts[1] - firstCash)),
  ]);
  return { rows: pages.flat().sort(compareRechargeLedgerEntries).slice(0, limit), totalCount };
}

export const RECHARGE_LEDGER_EXPORT_LIMIT = 100_000;

export async function readRechargeLedgerExport(sources: [RechargeLedgerSource, RechargeLedgerSource]) {
  const counts = await Promise.all(sources.map((source) => source.count()));
  const totalCount = counts[0] + counts[1];
  if (totalCount > RECHARGE_LEDGER_EXPORT_LIMIT) return { rows: null, totalCount };
  const streams = await Promise.all(sources.map(async (source, index) => {
    const rows: RechargeLedgerEntry[] = [];
    for (let offset = 0; offset < counts[index]; offset += 1_000) {
      rows.push(...await readExact(source, offset, Math.min(1_000, counts[index] - offset)));
    }
    return rows;
  }));
  return { rows: streams.flat().sort(compareRechargeLedgerEntries), totalCount };
}
