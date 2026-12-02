import { NextRequest, NextResponse } from "next/server";
import { authorizeToken, getTokenFromHeaders } from "@/lib/auth";
import { effectiveMemberStatus } from "@/lib/member-package-delivery";
import type { InvitationMonthlyReward, InvitationProgress, InvitationReward, InvitationRewardReceipt } from "@/lib/invitation-share";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const pageSize = 500;
const batchSize = 100;
type Attribution = { id: string; invitee_id: string; invited_at: string; activated_at: string | null; invitee_activated: boolean; risk_status: string; reward_network_blocked: boolean; risk_reasons: string[] | null };
type Invitee = { id: string; display_name: string | null; phone: string | null; member_status: string; member_expires_at: string | null };
type Grant = { id: string; invitation_record_id: string; reward_stage: string; status: string; eligibility_at: string | null; credits: number | string; cash_amount: number | string | null; sent_at: string | null };
type MonthlyTransaction = { id: string; amount: number | string; created_at: string; metadata: { month?: string } };
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };

async function readMonthlyReceipts(database: ReturnType<typeof getSupabaseAdminClient>, owner: string): Promise<InvitationRewardReceipt[]> {
  const receipts: InvitationRewardReceipt[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await database.from("credit_transactions")
      .select("id,amount,created_at,metadata").eq("user_id", owner)
      .eq("metadata->>source", "invitation_reward").eq("metadata->>stage", "monthly").gt("amount", 0)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + pageSize - 1);
    if (page.error) throw page.error;
    const rows = (page.data || []) as MonthlyTransaction[];
    for (const row of rows) {
      const period = row.metadata?.month;
      const month = typeof period === "string" && /^\d{4}-(0[1-9]|1[0-2])(?:-01)?$/u.test(period) ? period.slice(0, 7) : undefined;
      receipts.push({ id: "monthly:" + row.id, stage: "monthly", month, points: Number(row.amount), cash: 0, sentAt: row.created_at });
    }
    if (rows.length < pageSize) return receipts;
  }
}

export async function GET(request: NextRequest) {
  const token = getTokenFromHeaders(request.headers);
  if (!token) return NextResponse.json({ error: "请重新登录" }, { status: 401, headers });
  const auth = await authorizeToken(token);
  if (!auth.ok) return NextResponse.json({ error: "请重新登录" }, { status: 401, headers });
  const owner = auth.actor.userId;

  try {
    const database = getSupabaseAdminClient();
    const monthlyRequest = Promise.resolve(database.rpc("read_invitation_monthly_reward", { p_inviter_id: owner }))
      .then(result => result.error ? null : result.data as InvitationMonthlyReward & { qualifiedInvitationIds: string[] })
      .catch(() => null);
    const monthlyReceiptsRequest = readMonthlyReceipts(database, owner).catch(() => null);
    const rewardHistory: InvitationRewardReceipt[] = [];
    const records: Array<InvitationProgress & {
      invitee: { display_name: string; phone: string; member_status: string }; invitee_activated: boolean;
      invited_at: string; activated_at: string | null;
    }> = [];
    const now = Date.now();
    for (let offset = 0; ; offset += pageSize) {
      const page = await database.from("invitation_records")
        .select("id,invitee_id,invited_at,activated_at,invitee_activated,risk_status,reward_network_blocked,risk_reasons")
        .eq("inviter_id", owner).order("invited_at", { ascending: false })
        .order("id", { ascending: false }).range(offset, offset + pageSize - 1);
      if (page.error) throw page.error;
      const rows = (page.data || []) as Attribution[];

      for (let start = 0; start < rows.length; start += batchSize) {
        const batch = rows.slice(start, start + batchSize);
        const invitees = batch.map(item => item.invitee_id);
        const [users, assignments, grants, outcomes] = await Promise.all([
          database.from("users").select("id,display_name,phone,member_status,member_expires_at").in("id", invitees),
          database.rpc("invitation_latest_member_packages", { p_user_ids: invitees }),
          database.from("invitation_reward_grants").select("id,invitation_record_id,reward_stage,status,eligibility_at,credits,cash_amount,sent_at")
            .in("invitation_record_id", batch.map(item => item.id)).eq("recipient_user_id", owner)
            .in("reward_stage", ["registration", "activation"]),
          database.from("registration_reward_outcomes").select("user_id,state").in("user_id", invitees).eq("kind", "invited"),
        ]);
        if (users.error || assignments.error || grants.error || outcomes.error) throw users.error || assignments.error || grants.error || outcomes.error;
        const outcomeByUser = new Map((outcomes.data as Array<{ user_id: string; state: string }>).map(row => [row.user_id, row.state]));
        const byUser = new Map((users.data as Invitee[]).map(row => [row.id, row]));
        const byPackage = new Map((assignments.data as Array<{ user_id: string; profile_key: string | null }>).map(row => [row.user_id, row.profile_key]));
        const byGrant = new Map((grants.data as Grant[]).map(row => [row.invitation_record_id + ":" + row.reward_stage, row]));
        for (const row of batch) {
          const user = byUser.get(row.invitee_id);
          const memberStatus = effectiveMemberStatus(user?.member_status, user?.member_expires_at, now);
          const status = memberStatus === "active" ? (byPackage.get(row.invitee_id) === "super_vip" ? "vip" : "formal")
            : memberStatus === "trial" ? "trial"
            : row.activated_at || memberStatus === "expired" ? "expired" : "registered";
          const outcome = outcomeByUser.get(row.invitee_id);
          const name = user?.display_name || "好友";
          const unqualified = row.reward_network_blocked || (row.risk_reasons || []).some(reason => reason === "SAME_IP_RECENT" || reason === "SAME_IP_AS_INVITER")
            || outcome === "same_ip" || outcome === "unverified_ip";
          const rewards: InvitationReward[] = [];
          for (const stage of ["registration", "activation"] as const) {
            const grant = byGrant.get(row.id + ":" + stage);
            if (!grant) continue;
            const state = grant.status === "sent" ? "sent"
              : grant.status === "skipped" || row.risk_status === "blocked" || unqualified ? "unavailable"
              : grant.eligibility_at ? "pending" : "upcoming";
            rewards.push({ stage, state, points: state === "sent" ? Number(grant.credits) : null, sentAt: grant.sent_at });
            const points = Number(grant.credits);
            const cash = Number(grant.cash_amount);
            if (state === "sent" && grant.sent_at && (points > 0 || cash > 0)) {
              rewardHistory.push({ id: grant.id, stage, inviteeName: name, points, cash, sentAt: grant.sent_at });
            }
          }
          const phone = typeof user?.phone === "string" && /^1\d{10}$/u.test(user.phone)
            ? user.phone.slice(0, 3) + "****" + user.phone.slice(-4) : "";
          records.push({ id: row.id, name, status, registeredAt: row.invited_at, activatedAt: row.activated_at, rewards,
            invitee: { display_name: name, phone, member_status: user?.member_status || "inactive" },
            invited_at: row.invited_at, invitee_activated: row.invitee_activated === true, activated_at: row.activated_at });
        }
      }
      if (rows.length < pageSize) break;
    }

    const [monthly, monthlyReceipts] = await Promise.all([monthlyRequest, monthlyReceiptsRequest]);
    if (monthlyReceipts) rewardHistory.push(...monthlyReceipts);
    rewardHistory.sort((left, right) => Date.parse(right.sentAt) - Date.parse(left.sentAt) || right.id.localeCompare(left.id));
    let monthlyReward: InvitationMonthlyReward | null = null;
    if (monthly) {
      const { qualifiedInvitationIds, ...summary } = monthly;
      const qualified = new Set(qualifiedInvitationIds);
      for (const record of records) record.countsForMonthly = qualified.has(record.id);
      monthlyReward = summary;
    }
    return NextResponse.json({
      success: true,
      records,
      monthlyReward,
      rewardHistory,
      rewardHistoryIncomplete: monthlyReceipts === null,
      stats: {
        totalInvited: records.length,
        activatedCount: records.filter(row => row.invitee_activated).length,
        formalCount: records.filter(row => row.status === "formal").length,
        vipCount: records.filter(row => row.status === "vip").length,
        awaitingCount: records.filter(row => row.status === "registered" || row.status === "trial").length,
      },
    }, { headers });
  } catch {
    return NextResponse.json({ error: "邀请进度暂时无法读取，请重试" }, { status: 503, headers });
  }
}
