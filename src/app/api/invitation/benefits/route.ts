import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { authorizeToken, getTokenFromHeaders } from '@/lib/auth';
import { isPlatformDisplayHost } from '@/lib/white-label-host';
import type { WelcomeReceipt } from '@/lib/invitation-share';
export const dynamic="force-dynamic";
export async function GET(request:Request) {
  const options={headers:{"Cache-Control":"private, no-store","Vary":"Cookie, Authorization"}};
  try {
    const db=getSupabaseAdminClient();
    const [benefits,setting,milestones]=await Promise.all([
      db.from("invitation_benefits").select("id,title,content,created_at").eq("is_active",true).order("created_at",{ascending:false}).limit(5),
      db.from("member_package_automation_settings").select("enabled,profile_key").eq("automation_key","invited_registration_welcome").single(),
      db.rpc("invitation_milestone_amounts"),
    ]);
    if(benefits.error || setting.error || milestones.error || !setting.data || !milestones.data)throw Error();

    const automatic = setting.data.enabled === true;
    const template = automatic ? await db.from("member_permission_profiles").select("credits,duration_days")
      .eq("profile_key",setting.data.profile_key).eq("is_active",true).eq("is_selectable",true)
      .eq("membership_status","trial").gt("duration_days",0).order("version",{ascending:false}).limit(1).single() : null;
    if (template && (template.error || !template.data)) throw Error();
    const url = new URL(process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_BASE_URL || "https://zyuani8.com");
    const origin=url.protocol==="https:" && isPlatformDisplayHost(url.hostname) && !["localhost","127.0.0.1","[::1]"].includes(url.hostname) ? url.origin : "https://zyuani8.com";
    const offer={origin,credits:Number(template?.data?.credits || 0),durationDays:Number(template?.data?.duration_days || 0),directCredits:Number(milestones.data.direct_registration),automatic,registrationReward:Number(milestones.data.registration),activationReward:Number(milestones.data.activation)};
    let receipt: WelcomeReceipt | null = null;
    const token=getTokenFromHeaders(request.headers);
    if(token) {
      const auth=await authorizeToken(token);
      if(!auth.ok)return NextResponse.json({error:"请重新登录"},{...options,status:401});
      const {data,error}=await db.from("registration_reward_outcomes").select("kind,state,amount").eq("user_id",auth.actor.userId).maybeSingle();
      if(error)throw error;
      if (data) receipt = { kind: data.kind, state: data.state === "sent" ? "sent" : data.state === "reserved" ? "pending" : "unavailable", amount: Number(data.amount || 0) };
      if(!receipt) {
        const prior=await db.from("invitation_reward_grants").select("credits").eq("recipient_user_id",auth.actor.userId).eq("reward_stage","invitee_welcome").eq("status","sent").limit(1).maybeSingle();
        if(prior.error)throw prior.error;
        if(prior.data)receipt={kind:"invited",state:"sent",amount:prior.data.credits};
      }
    }
    const publicBenefits = (benefits.data || []).filter((entry: { title: string; content: string }) =>
      !/(?:公网\s*IP|同\s*IP|IP\s*地址|共用网络|共享网络)/iu.test(entry.title + " " + entry.content));
    return NextResponse.json({success:true,benefits:publicBenefits,offer,receipt},options);
  } catch {
    return NextResponse.json({error:"邀请福利暂时不可读取，请重试。"},{...options,status:503});
  }
}
