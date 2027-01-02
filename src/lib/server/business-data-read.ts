import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { getAccountGovernanceInfo } from '@/lib/account-governance';
import { historicalBillingEvidence } from '@/lib/business-billing-evidence';
import { describeBusinessRow, type BusinessMeaning } from '@/lib/business-data-standard';

type AccountRow = {id:string;username:string|null;display_name:string|null;email:string|null;role:string;status:string|null;is_active:boolean|null;member_status:string|null;credits:number|null;cash_balance:number|null;created_at:string|null};
type WalletEvidenceRow = {id:string;type:string;metadata:unknown;balance_after:number|null};

/** Includes deletion tombstones; contacts are used only for fixture classification. */
export async function readBusinessAccounts(page: number, pageSize: number) {
  const db = getSupabaseAdminClient();
  const {data, count, error} = await db.from('users')
    .select('id,username,display_name,email,role,status,is_active,member_status,credits,cash_balance,created_at', {count:'exact'})
    .order('id').range((page - 1) * pageSize, page * pageSize - 1);
  if (error || !data || count === null) throw Error('BUSINESS_ACCOUNTS_UNAVAILABLE');
  return { users: (data as AccountRow[]).map(u => {
    const flags = getAccountGovernanceInfo(u);
    return {id:u.id, name:u.display_name || '姓名待核实', role:u.role,
      status:u.status, isActive:u.is_active, memberStatus:u.member_status,
      credits:u.credits, cashBalance:u.cash_balance, createdAt:u.created_at,
      accountKind:u.status === 'retired_fixture' || flags.isFixture ? 'fixture' : flags.isSuspicious ? 'suspicious' : 'normal',
      accountFlags:{isFixture:flags.isFixture}};
  }), totalCount:count };
}

/** Fetch only metadata for already-authorized, returned wallet rows. Never return raw metadata. */
export async function attachHistoricalBilling(rows: Record<string, unknown>[], userId: string) {
  const db = getSupabaseAdminClient(), result = [...rows];
  for (const category of ['credits','cash']) {
    const ids = rows.filter(r => r.category === category).map(r => r.id as string);
    if (!ids.length) continue;
    const {data, error} = await db.from(category === 'credits' ? 'credit_transactions' : 'cash_transactions')
      .select('id,type,metadata,balance_after').eq('user_id',userId).in('id',ids);
    if (error || !data || data.length !== ids.length) throw Error('BUSINESS_BILLING_EVIDENCE_UNAVAILABLE');
    const byId = new Map((data as WalletEvidenceRow[]).map(r => [String(r.id),r]));
    for (const row of result) if (row.category === category) {
      const original=byId.get(String(row.id));
      row.billingEvidence = historicalBillingEvidence(original?.metadata,row.createdAt);
      const balance=original?.balance_after;row.balanceAfter=balance!==null&&balance!==undefined&&Number.isFinite(Number(balance))?Number(balance):null;
      if(original?.type==='admin_adjust'&&row.flow!=='benefit'){
        row.flow='adjustment';const prior=row.business as BusinessMeaning;
        row.business=describeBusinessRow('wallet',row,{userId,userName:prior.person,administrator:prior.audience==='internal'});
      }
    }
  }
  return result;
}
