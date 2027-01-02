import { isLikelyMojibake, normalizeDisplayText } from "@/lib/display-normalization";

export type AccountLike = {
  username?: string | null;
  name?: string | null;
  display_name?: string | null;
  displayName?: string | null;
  phone?: string | null;
  email?: string | null;
  role?: string | null;
  status?: string | null;
  member_status?: string | null;
  memberStatus?: string | null;
  last_sign_in_at?: string | null;
  lastActive?: string | null;
  allowed_categories?: unknown;
  allowedCategories?: unknown;
};

export type AccountGovernanceInfo = {
  isFixture: boolean;
  isSuspicious: boolean;
  label: string | null;
  reasons: string[];
};

function normalized(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function isReservedFixtureEmail(email: unknown): boolean {
  const value = normalized(email);
  return /@(?:example\.invalid|example\.test|test\.invalid|fixture\.invalid)$/iu.test(value);
}

function hasFixtureName(value: unknown): boolean {
  const text = normalized(value);
  return /(?:^|[\s_-])(?:e2e|test|fixture|sandbox|自动化验收)(?:$|[\s_-])/iu.test(text)
    || /^e2e[_-]/iu.test(text)
    || /^test[_-]/iu.test(text)
    || text.includes("e2e");
}

// Older local acceptance scripts created these identities without the shared E2E prefix.
function isLegacyAcceptanceAccount(account: AccountLike): boolean {
  const username = normalized(account.username);
  const name = String(account.display_name ?? account.displayName ?? account.name ?? "").trim();
  const closureId = /^mc_([0-9a-f]{20,32})$/u.exec(username)?.[1];
  const closureName = closureId ? `清风旅人${closureId.slice(0, 8)}` : null;
  return (closureName !== null && (name === closureName || name === `${closureName}·已核对`))
    || (/^chatqa_[0-9a-f]{8}$/u.test(username) && ["聊天核验", "模型聊天验收"].includes(name))
    || (/^local_credit_[a-f0-9]{8,12}$/u.test(username) && name === "本地对话计费验收")
    || (/^zz_sess_[a-z0-9]{8}$/u.test(username) && name === "会话测试")
    || (/^studioqa[0-9a-f]{8}$/u.test(username) && ["带货本机验收", "本机验收建号"].includes(name))
    || (/^pub-ui-[0-9a-f]{32}$/u.test(username) && name === "发布中心本地验收")
    || (/^final-ui-admin-[0-9a-f-]+$/u.test(username) && name === "最终界面验收管理员");
}

function hasNeverLoggedIn(account: AccountLike): boolean {
  return !account.last_sign_in_at && !account.lastActive;
}

function hasNoUserScope(account: AccountLike): boolean {
  const cats = account.allowedCategories ?? account.allowed_categories;
  return Array.isArray(cats) && cats.length === 0;
}

export function getAccountGovernanceInfo(account: AccountLike): AccountGovernanceInfo {
  const reasons: string[] = [];
  const displayName = account.displayName ?? account.display_name ?? account.name ?? "";

  if (isLegacyAcceptanceAccount(account)) reasons.push("本地验收专用账号格式");
  if (isReservedFixtureEmail(account.email)) reasons.push("测试邮箱域");
  if (hasFixtureName(account.username) || hasFixtureName(displayName)) reasons.push("E2E/测试命名");
  if (isLikelyMojibake(displayName)) reasons.push("显示名乱码");
  if (hasNeverLoggedIn(account)) reasons.push("从未登录");
  if (hasNoUserScope(account)) reasons.push("无功能权限");

  const isFixture = isLegacyAcceptanceAccount(account) || isReservedFixtureEmail(account.email)
    || hasFixtureName(account.username)
    || hasFixtureName(displayName);
  const isSuspicious = isFixture || reasons.length >= 3;

  return {
    isFixture,
    isSuspicious,
    label: isFixture ? "测试/验收账号" : isSuspicious ? "可疑账号" : null,
    reasons,
  };
}

export function shouldRejectReservedFixtureIdentity(account: AccountLike): boolean {
  return isLegacyAcceptanceAccount(account) || isReservedFixtureEmail(account.email)
    || hasFixtureName(account.username)
    || hasFixtureName(account.displayName ?? account.display_name ?? account.name);
}

export function normalizeAccountDisplayName(account: AccountLike, fallback = "未知用户"): string {
  const rawName = account.name ?? account.displayName ?? account.display_name ?? account.username ?? account.phone ?? "";
  const normalizedName = normalizeDisplayText(rawName, "");
  const governance = getAccountGovernanceInfo(account);
  if (governance.isFixture && (!normalizedName || /\?{3,}/u.test(String(rawName)) || isLikelyMojibake(rawName))) {
    return "E2E测试账号（已隔离）";
  }
  return normalizedName || normalizeDisplayText(account.phone, fallback) || fallback;
}
