import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { getAccountGovernanceInfo } from '@/lib/account-governance';

export async function operatingRoster(source: string) {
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
  return ids;
}
