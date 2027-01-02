export type ReviewSection = "orders" | "jobs" | "cards" | "retention" | "models" | "faults";
export const sections: Record<ReviewSection, string> = {
  orders: "支付与退款", jobs: "创作交付", faults: "故障排查", cards: "卡密核销", retention: "会员留存", models: "模型稳定性",
};
export type ReviewMetric = { id: string; label: string; value: string; detail?: string; section: ReviewSection; attention?: boolean };
export type ReviewEvent = { at: string; text: string };
export type ReviewRow = {
  id: string; cells: string[]; events?: ReviewEvent[]; note?: string;
  group?: string; lookup?: string; signature?: string; seen?: string;
};
export type ReviewReport = {
  at: string; metrics: ReviewMetric[]; headers: string[]; rows: ReviewRow[]; total: number; page: number;
  notices?: ServiceNotice[];
  hint: string; note?: string; options?: Record<string, string[]>; flags?: { finance: boolean; resolve: boolean; download: boolean };
};
export type ServiceNotice = { title: string; advice: string; last: string };
export type ReviewOverview = {
  at: string;
  finance: boolean;
  orders?: { pending: number; amount: number; refunds: number } | null;
  jobs: { overdue: number; charged?: number } | null;
  cards?: { redeemed: number; available: number; soon: number } | null;
  retention: { registered: number; created: number; nextDay: number | null; week: number | null } | null;
  models?: { delivered: number; failed: number } | null;
  notices?: ServiceNotice[] | null;
};
export const reviewPageSize = 12;
export const reviewIdPattern = /^(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|[a-f0-9]{64}|trace_[a-f0-9]{32}|vt_[a-f0-9]{40}|(?:order|card|task)_[a-f0-9]{20}|(?:llm|voice|extract|video|image)_[a-z0-9_-]{12,120})$/iu;
