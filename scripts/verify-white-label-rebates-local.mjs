import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

const runtime=JSON.parse((await readFile('F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json','utf8')).replace(/^\uFEFF/,''));
const {host,port,database}=runtime.ownerConnection;
assert(runtime.localOnly && host==='127.0.0.1' && Number(port)===54322 && database==='zimeiti_local');
const db=new pg.Client({host,port,database,user:'postgres',password:runtime.postgresPassword});
const query=(sql,args=[])=>db.query(sql,args);
const rpc=async(name,args)=>(await query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as v',args)).rows[0].v;
const partner=randomUUID(),other=randomUUID(),member=randomUUID(),main=randomUUID(),domain=randomUUID()+'.example.cn';
const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const statement=(p=partner,s=null)=>rpc('white_label_rebate_statement',[p,today,today,1,s]);
const rate=(version,bps)=>rpc('white_label_rebate_rate',[partner,version,bps,'qa-owner']);
const settle=(amount,ref)=>rpc('white_label_settle_rebate',[partner,amount,ref,'qa-owner']);
const fail=async(fn,pattern)=>{await query('savepoint expected_failure');await assert.rejects(fn,pattern);await query('rollback to expected_failure');};
async function pay(user,amount,type='cash') {
  const order=randomUUID();await query('insert into payment_orders(user_id,trade_order_id,type,amount,credits_amount) values($1,$2,$3,$4,$5)',[user,order,type,amount,type==='credits'?9999:null]);
  const args=[order,'xunhupay',order,randomUUID(),amount];await rpc('fulfill_payment_order_with_evidence_atomic',args);await rpc('fulfill_payment_order_with_evidence_atomic',args);return order;
}
await db.connect();
try{
  await query('begin');
  // Include the pending migration when run before local apply. Test data and DDL roll back together.
  if(!(await query("select to_regclass('public.white_label_rebate_entries') as r")).rows[0].r){
    const sql=await readFile(new URL('../supabase/migrations/20261129134000_white_label_recharge_rebates.sql',import.meta.url),'utf8');
    await query(sql.replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,''));
  }
  const hash=createHash('sha256').update(domain).digest('hex');
  const draft=await rpc('save_white_label_site_draft',[{profileId:null,expectedRevision:0,brandName:'返点验收',brandShortName:'',brandSlogan:'',brandDescription:'',contact:{name:'',wechat:'',phone:'',email:''},assetIds:{},appearance:{companyName:'',publicName:'',welcomeMessage:'',primary:'#18404A',accent:'#785839',font:'editorial',layout:'compact'},domain:{requestedHostname:domain,asciiHostname:domain,unicodeHostname:domain,expectedTxtName:'_zimeiti-domain-verification.'+domain},tokenHash:hash},randomUUID(),randomUUID()]);
  const site=draft.profileId;
  await query('insert into white_label_partners(id,name) values($1::uuid,$1::text),($2::uuid,$2::text)',[partner,other]);
  await query('insert into white_label_partner_sites(profile_id,partner_id) values($1,$2)',[site,partner]);
  for(const id of [member,main])await query("insert into users(id,username,password_hash,display_name,role,is_active,status,cash_balance,credits) values($1,$2,'x','学员','student',true,'active',0,0)",[id,'u'+id.replaceAll('-','')]);
  await query('insert into white_label_registrations(user_id,profile_id,source_host) values($1,$2,$3)',[member,site,domain]);
  const scope=async s=>(await query("select id from operating_dashboard_source_members($1) where id=any($2)",[s,[member,main]])).rows.map(r=>r.id);
  assert.deepEqual(await scope('main'),[main]);assert.deepEqual(await scope('partner'),[member]);
  await pay(member,5);assert.equal((await statement()).total,0);
  await rate(0,1250);await fail(()=>rate(0,1000),/RATE_CHANGED/);
  // All fixtures share one transaction. Move each new policy just before the order timestamp.
  const active=()=>query("update white_label_rebate_rates set starts_at=now()-interval '1 second' where partner_id=$1",[partner]);
  await active();const order=await pay(member,100,'credits');await pay(main,100);
  assert.equal((await statement()).balance,12.50);assert.equal((await statement(other)).total,0);
  await rate(1,2000);await active();await pay(member,10);
  const receipt=randomUUID();await settle('14.50',receipt);await settle('14.50',receipt);
  await fail(()=>settle('1',randomUUID()),/INSUFFICIENT_REBATE/);await fail(()=>settle('12',receipt),/RECEIPT_TAKEN/);
  await query("update payment_orders set status='refunded',refunded_at=now(),provider_refund_amount=100 where trade_order_id=$1",[order]);
  await query("update payment_orders set status='refunded' where trade_order_id=$1",[order]);
  const result=await statement();assert.deepEqual([result.balance,result.earned,result.refunded,result.settled,result.total],[-12.5,14.5,12.5,14.5,4]);
  const report=(ids)=>rpc('admin_operating_dashboard',[ids,today,today,true]);
  const all=await report([main,member]), mainReport=await report(await scope('main')), branded=await report(await scope('partner'));
  assert.deepEqual([all.members.total,all.period.finance.paid,all.period.finance.net],[2,215,115]);
  for(const field of ['paid','net','refund','payments','payers'])assert.equal(all.period.finance[field],mainReport.period.finance[field]+branded.period.finance[field]);
  const bySite=await statement(partner,site);assert.equal(bySite.balance,null);assert.equal(bySite.total,3);
  await rate(2,0);await active();await pay(member,100);assert.equal((await statement()).total,4);
  for(const role of ['anon','authenticated'])assert.equal((await query("select has_function_privilege($1,'white_label_settle_rebate(uuid,numeric,text,text)','EXECUTE') or has_table_privilege($1,'white_label_rebate_entries','SELECT') as granted",[role])).rows[0].granted,false);
  console.log('PASS: source partition, credits/cash payment fulfillment and replay, rate history, account isolation, settlement replay, limits, refund after payout, pause, permissions. All fixtures rolled back.');
} finally { await query('rollback');await db.end(); }
