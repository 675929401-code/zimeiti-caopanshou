export interface DashboardFinance {
  paid: number; payers: number; payments: number; cashPaid: number; creditsPaid: number;
  refund: number; refunds: number; net: number; gift: number; manualCash: number; manualCredits: number;
}
export interface DashboardPeriod {
  newMembers: number; firstFormal: number; active: number; creators: number; jobs: number;
  delivered: number; failed: number; running: number; unknown: number; cancelled: number;
  finance: DashboardFinance | null;
}
export interface OperatingDashboard {
  members: { total: number; formal: number; trial: number; inactive: number; expired: number; undatedFormal: number };
  period: DashboardPeriod;
  days: (DashboardPeriod & { date: string })[];
  categories: { category: string; jobs: number; creators: number; delivered: number }[];
  lifetimePaid: number | null;
}
const DAY = 86400000;
export function shanghaiToday(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export function offsetDashboardDate(date: string, offset: number) {
  return new Date(Date.parse(date + 'T00:00:00Z') + offset * DAY).toISOString().slice(0, 10);
}
export function validDashboardRange(start: string, end: string, today = shanghaiToday()) {
  const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d))
    && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
  return valid(start) && valid(end) && start <= end && end <= today && Date.parse(end) - Date.parse(start) < 366 * DAY;
}
