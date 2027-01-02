"use client";

export const ACCOUNT_NOTICE_CHANNEL = "account-notifications-v1";
export const ACCOUNT_NOTICE_READ = "account-notification-read";

export function isRechargeNotice(item: {type: string; has_cami_code?: boolean}) {
  return !item.has_cami_code && ["wallet_recharge", "wallet_cash", "wallet_credit"].includes(item.type);
}

const beijing = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function rechargeTimeLabel(creditedAt?: string | null, notifiedAt?: string) {
  if (creditedAt && Number.isFinite(Date.parse(creditedAt))) {
    return "到账时间 " + beijing.format(new Date(creditedAt)) + "（北京时间）";
  }
  if (notifiedAt && Number.isFinite(Date.parse(notifiedAt))) {
    return "通知时间 " + beijing.format(new Date(notifiedAt)) + "（北京时间）";
  }
  return "到账时间暂未取得";
}

// Send invalidations only. Each tab re-reads its own signed-in account.
export function announceNoticeRead() {
  window.dispatchEvent(new Event(ACCOUNT_NOTICE_READ));
  try {
    const channel = new BroadcastChannel(ACCOUNT_NOTICE_CHANNEL);
    channel.postMessage({type:"read"});
    channel.close();
  } catch { /* Other tabs also refresh on focus and poll. */ }
}

export type RechargeReference = {kind: "cami" | "online"; ref: string};
export async function acknowledgeRecharge(token: string, recharge: RechargeReference) {
  const response = await fetch("/api/notifications/user", {
    method: "PUT", keepalive: true, signal: AbortSignal.timeout(8000),
    headers: {Authorization: "Bearer " + token, "Content-Type":"application/json"},
    body: JSON.stringify({recharge}),
  });
  const receipt = await response.json();
  if (!response.ok || receipt?.success !== true || receipt.status !== "read"
    || typeof receipt.notificationId !== "string" || !receipt.notificationId
    || receipt.recharge?.kind !== recharge.kind || receipt.recharge?.ref !== recharge.ref
    || typeof receipt.readAt !== "string" || !Number.isFinite(Date.parse(receipt.readAt))) {
    throw new Error("RECHARGE_READ_UNCONFIRMED");
  }
}
