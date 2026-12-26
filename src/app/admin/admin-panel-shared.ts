export interface UserInfo {
  id: string;
  username?: string;
  name: string;
  displayName?: string; // deprecated, use name
  phone: string;
  email: string;
  role: string;
  credits: number;
  cashBalance?: number;
  cash_balance?: number; // deprecated, use cashBalance
  is_active?: boolean;
  isActive?: boolean;
  status?: string;
  memberStatus?: string;
  packageDeliveryLevel?: number | null;
  last_sign_in_at?: string | null;
  lastActive?: string;
  created_at?: string;
  createdAt?: string;
  allowed_categories?: string[] | null;
  allowedCategories?: string[] | null;
  allowed_navigation_keys?: string[] | null;
  allowedNavigationKeys?: string[] | null;
  featureNavigationKeys?: string[] | null;
  permissionRevision?: number;
  totalCreditRecharge?: number;
  totalCashRecharge?: number;
  totalCreditConsume?: number;
  totalCashConsume?: number;
  accountKind?: "normal" | "fixture" | "suspicious";
  accountFlags?: {
    isFixture?: boolean;
    isSuspicious?: boolean;
    label?: string | null;
    reasons?: string[];
  };
  accountFlagReasons?: string[];
}

export const inputCls = "w-full px-3 py-2.5 bg-[var(--card)] border border-[var(--border)] rounded-xl text-sm text-[var(--foreground)] outline-none focus:border-[var(--primary)] transition-colors placeholder-[var(--muted-foreground)]";
export const labelCls = "block text-sm text-[var(--secondary-foreground)] mb-1.5";
export const cardCls = "bg-[var(--card)] rounded-lg p-4 border border-[var(--border)]";
export const btnPrimary = "px-4 py-2.5 bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)] rounded-xl text-sm font-semibold hover:bg-[var(--accent)] hover:border-[var(--primary)]/30 transition-colors";
export const btnGhost = "px-4 py-2.5 text-[var(--secondary-foreground)] rounded-xl text-sm hover:bg-[var(--border)] transition-colors";

export function isFixtureUser(user?: UserInfo | null): boolean {
  return Boolean(user?.accountFlags?.isFixture || user?.accountKind === "fixture");
}

export function formatAdminDate(value?: string | null): string {
  if (!value) return "暂无";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "暂无";
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const valueOf = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || "--";
  return `${valueOf("year")}-${valueOf("month")}-${valueOf("day")} ${valueOf("hour")}:${valueOf("minute")}`;
}

export async function downloadAdminReconciliation(url: string, token: string | null, fallbackName: string) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token || ""}` }, cache: "no-store" });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || "对账文件生成失败");
  }
  if (!/^text\/csv(?:;|$)/i.test(response.headers.get("content-type") || "")) throw new Error("对账接口暂未返回 CSV 文件");
  const blob = await response.blob();
  if (!blob.size) throw new Error("对账文件为空");
  const disposition = response.headers.get("content-disposition") || "";
  const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  let fileName = fallbackName;
  try { if (encodedName) fileName = decodeURIComponent(encodedName); } catch { /* Keep the local UTF-8 filename. */ }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}
