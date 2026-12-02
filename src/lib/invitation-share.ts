export const INVITATION_INTEGRITY_COPY = "请如实填写注册信息。平台有权取消或追回违规奖励，相关后果由提交虚假信息的用户承担。";

export type WelcomeOffer = {
  origin: string;
  credits: number;
  durationDays: number;
  automatic: boolean;
  directCredits: number;
  registrationReward: number;
  activationReward: number;
};
export type WelcomeReceipt = { kind: string; state: "sent" | "pending" | "unavailable"; amount: number };
export type InvitationReward = {
  stage: "registration" | "activation";
  state: "sent" | "pending" | "upcoming" | "unavailable";
  points: number | null;
  sentAt: string | null;
};
export type InvitationMonthlyReward = {
  threshold: number;
  points: number;
  month: string;
  qualifiedCount: number;
  creditedAt: string | null;
};
export type InvitationRewardReceipt = {
  id: string;
  stage: InvitationReward["stage"] | "monthly";
  inviteeName?: string;
  month?: string;
  points: number;
  cash: number;
  sentAt: string;
};
export type InvitationProgress = {
  id: string;
  name: string;
  status: "registered" | "trial" | "formal" | "vip" | "expired";
  registeredAt: string;
  activatedAt: string | null;
  rewards: InvitationReward[];
  countsForMonthly?: boolean;
};

export function buildInvitationShareText(code: string, offer: WelcomeOffer) {
  const signup = "使用有效邀请码注册。";
  const welcome = offer.automatic
    ? `符合活动条件的好友${offer.credits > 0 ? `可获 ${offer.credits.toLocaleString("zh-CN")} 体验积分` : "可领取体验权益"}${offer.durationDays > 0 ? `，体验权益有效 ${offer.durationDays} 天` : ""}。`
    : "";
  return [
    "邀请你体验自媒体操盘手",
    signup + welcome,
    `官网注册　${offer.origin}/register?invite=${encodeURIComponent(code)}`,
    `一次性邀请码　${code}`,
    INVITATION_INTEGRITY_COPY,
  ].join("\n");
}

export async function getInvitationShareText(code: string) {
  const response = await fetch("/api/invitation/benefits", { cache: "no-store" });
  if (!response.ok) throw Error("未能读取当前邀请福利，请重试。");
  const { offer } = await response.json();
  if (!offer) throw Error("邀请福利暂不可用。");
  return buildInvitationShareText(code, offer);
}
