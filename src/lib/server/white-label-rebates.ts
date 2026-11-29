import 'server-only';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { validDashboardRange } from '@/lib/operating-dashboard';
import { privateReply, safeId } from './white-label-program';

export async function rebateStatement(q: URLSearchParams) {
  const partner = q.get('partner'), site = q.get('site'), start = q.get('start') ?? '', end = q.get('end') ?? '';
  const page = Number(q.get('page') ?? 1);
  if (!safeId(partner) || (site !== null && !safeId(site)) || !validDashboardRange(start,end) || !Number.isSafeInteger(page) || page < 1 || page > 1000000) {
    return privateReply({error:'请选择代理商和有效日期。'},400);
  }
  const {data,error} = await getSupabaseAdminClient().rpc('white_label_rebate_statement',{
    p_partner:partner, p_site:site, p_start:start, p_end:end, p_page:page,
  });
  if (error) throw error;
  return privateReply(data);
}
