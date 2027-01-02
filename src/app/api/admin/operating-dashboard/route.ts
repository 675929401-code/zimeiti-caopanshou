import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { operatingRoster } from '@/lib/server/operating-roster';
import { canViewAdminMemberBilling } from '@/lib/admin-member-data-boundary';
import { authorizeAdminCapability, readAdminStepUpSnapshot } from '@/lib/server/admin-governance-authority';
import { validDashboardRange } from '@/lib/operating-dashboard';

export const dynamic = 'force-dynamic';
import { observedOperation } from "@/lib/server/observed-operation";

export async function GET(request: NextRequest) {
  return observedOperation(request, "admin.operating-dashboard", handleGET);
}

async function handleGET(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, 'members.view', { operation: 'operating_dashboard_read' });
  if (!auth.ok) return auth.response;
  const params = request.nextUrl.searchParams;
  const source = params.get('source') ?? 'all';
  const start = params.get('start') ?? '';
  const end = params.get('end') ?? '';
  const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  if (!['all','main','partner'].includes(source)) return reply({error:'会员来源无效。'},400);
  if (!validDashboardRange(start, end)) return reply({ error: '请选择截至今天、最多 366 天的有效日期范围。' }, 400);
  try {
    const includeFinance = params.get('finance') === '1' && canViewAdminMemberBilling(auth.access)
      && (await readAdminStepUpSnapshot(request, auth.actor.userId, 'billing.view')).status === 'ready';
    const db = getSupabaseAdminClient();
    const ids = await operatingRoster(source);
    const { data, error } = await db.rpc('admin_operating_dashboard', {
      p_members: ids, p_start: start, p_end: end, p_finance: includeFinance,
    });
    if (error || !data) throw Error('aggregate');
    return reply(data);
  } catch {
    return reply({ error: '运营数据暂时无法读取，请重试。' }, 503);
  }
}
