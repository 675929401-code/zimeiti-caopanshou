export type WelcomeOffer = {origin:string; credits:number; durationDays:number; automatic:boolean; directCredits:number};
export type WelcomeReceipt = {kind:string;state:string;amount:number};
export function buildInvitationShareText(code:string,offer:WelcomeOffer) {
  return [
    "送你一份自媒体操盘手新人体验包",
    `用下面的邀请码注册，可获 ${offer.credits} 体验积分${offer.durationDays ? "，体验权益有效 "+offer.durationDays+" 天" : ""}。`,
    `官网注册　${offer.origin}/register?invite=${encodeURIComponent(code)}`,
    `一次性邀请码　${code}`,
    "",
    `请用本人 QQ 邮箱和手机号注册。${offer.automatic?"符合条件后由主站自动发放。":"由主站审核后发放。"}`,
    `未填邀请码自主注册可获 ${offer.directCredits} 积分。两种新人福利合计每个公网 IP 限领一份。`
  ].join("\n");
}
export async function getInvitationShareText(code:string) {
  const response=await fetch("/api/invitation/benefits",{cache:"no-store"});
  if(!response.ok)throw Error("未能读取当前邀请福利，请重试。");
  const {offer}=await response.json();
  if(!offer)throw Error("邀请福利暂不可用。");
  return buildInvitationShareText(code,offer);
}
