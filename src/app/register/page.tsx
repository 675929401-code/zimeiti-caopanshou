import { registrationSource } from "@/lib/server/white-label-registration";
import { redirect } from "next/navigation";
import { registrationLink } from "@/lib/server/white-label-registration";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import type { Metadata } from "next";
import { AppRouteShell } from "@/components/app-route-shell";
import { PublicAuthPage } from "@/features/public-auth/public-auth-page";
import { normalizeAuthRedirect } from "@/features/public-auth/safe-auth-redirect";

export const metadata: Metadata = {
  title: "注册",
  description: "使用 QQ 邮箱验证码和手机号注册，有邀请码可领取受邀新人福利。",
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ wl?:string; redirect?: string | string[]; invite?: string | string[]; invitationCode?: string | string[] }>;
}) {
  const params = await searchParams;
  const redirectTo = normalizeAuthRedirect(params.redirect);
  const rawInvitationCode = Array.isArray(params.invite)
    ? params.invite[0]
    : params.invite || (Array.isArray(params.invitationCode) ? params.invitationCode[0] : params.invitationCode) || "";
  const invitationCode = /^[A-Z0-9]{8}$/u.test(String(rawInvitationCode).toUpperCase())
    ? String(rawInvitationCode).toUpperCase()
    : "";

  const source=registrationSource(params.wl);
  const db=getSupabaseAdminClient();
  if (!params.wl && invitationCode) {
    const origin=await db.rpc("white_label_invite_origin",{p_code:invitationCode});
    if(origin.data?.[0]) { const link=new URL(registrationLink(origin.data[0].hostname,origin.data[0].release)); link.searchParams.set("invite",invitationCode); redirect(link.toString()); }
  }
  const profile=source ? await db.from("white_label_profiles").select("profile_id").eq("published_release_id",source.release).eq("site_paused",false).maybeSingle() : null;
  const policy=profile?.data ? await db.from("white_label_site_programs").select("invite_required").eq("profile_id",profile.data.profile_id).maybeSingle():null;
  const required=Boolean(params.wl) && policy?.data?.invite_required!==false;
  return (
    <AppRouteShell>
      {params.wl && <p className="px-4 py-2 text-center text-sm" role="status">{source && profile?.data ? "注册来源 · " + source.host : "注册入口已过期，请从品牌站重新进入。"}</p>}
      <PublicAuthPage inviteRequired={required} kind="register" redirectTo={redirectTo} invitationCode={invitationCode} />
    </AppRouteShell>
  );
}
