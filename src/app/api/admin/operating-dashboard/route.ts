import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { getAccountGovernanceInfo } from '@/lib/account-governance';
import { canViewAdminMemberBilling } from '@/lib/admin-member-data-boundary';
import { authorizeAdminCapability, readAdminStepUpSnapshot } from '@/lib/server/admin-governance-authority';
import { validDashboardRange } from '@/lib/operating-dashboard';

export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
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
    const ids: string[] = [];
    let cursor = '';
    // Reuse the directory's full historical fixture classification on the server.
    // A keyset cursor also works when PostgREST enforces a smaller row cap.
    for (;;) {
      let query = db.from('users').select('id,username,display_name,email').neq('role','admin')
        .or('status.is.null,status.not.in.(retired_fixture,deleted)');
      if (source !== 'all') query = db.rpc('operating_dashboard_source_members',{p_source:source});
      query = query.order('id').limit(500);
      if (cursor) query = query.gt('id', cursor);
      const { data, error } = await query;
      if (error || !data) throw Error('roster');
      if (!data.length) break;
      for (const user of data) if (!getAccountGovernanceInfo(user).isFixture) ids.push(user.id);
      cursor = data[data.length - 1].id;
    }
    const { data, error } = await db.rpc('admin_operating_dashboard', {
      p_members: ids, p_start: start, p_end: end, p_finance: includeFinance,
    });
    if (error || !data) throw Error('aggregate');
    return reply(data);
  } catch {
    return reply({ error: '运营数据暂时无法读取，请重试。' }, 503);
  }
}
