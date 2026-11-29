import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const runtimePath = process.env.LOCAL_ACCEPTANCE_RUNTIME_PATH ||
  'F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json';
const runtime = JSON.parse((await readFile(runtimePath, 'utf8')).replace(/^\uFEFF/,''));
assert.ok(runtime.localOnly && runtime.ownerConnection.host === '127.0.0.1' &&
  runtime.ownerConnection.database === 'zimeiti_local' && Number(runtime.ownerConnection.port) === 54322);
const db = new pg.Client({ ...runtime.ownerConnection, application_name:'dashboard-local-contract' });
await db.connect();
try {
  await db.query('begin');
  const def = (await db.query("select pg_get_functiondef('public.admin_operating_dashboard(text[],date,date,boolean)'::regprocedure) def")).rows[0].def;
  const tables = [...new Set([...def.matchAll(/(?:FROM|JOIN) public\.([a-z_]+)/gi)].map(m=>m[1]))];
  for (const table of tables) await db.query('create temp table '+table+' as select * from public.'+table+' with no data');
  await db.query(def.replaceAll('public.','pg_temp.'));
  const one = '00000000-0000-4000-8000-000000000001', two = '00000000-0000-4000-8000-000000000002';
  const admin = '00000000-0000-4000-8000-000000000003', fixture = '00000000-0000-4000-8000-000000000004';
  async function insert(table, cols, rows) {
    for (const row of rows) await db.query('insert into pg_temp.'+table+' ('+cols+') values ('+row.map((_,i)=>'$'+(i+1)).join(',')+')', row);
  }
  const d0='2026-10-31T15:59:59Z',d1='2026-10-31T16:00:00Z',d2='2026-11-01T16:00:00Z';
  await insert('users','id,role,member_status,created_at',[[one,'student','active',d0],[two,'student','trial',d1],[admin,'admin','active',d1],[fixture,'student','active',d1]]);
  await insert('member_first_formal_observations','user_id,first_formal_at',[[one,d1]]);
  await insert('login_logs','user_id,status,created_at',[[one,'success',d1],[one,'success',d2],[two,'failed',d2],[admin,'success',d2],[fixture,'success',d2]]);
  await insert('video_tasks','id,user_id,status,video_url,created_at', [['v',one,'completed','https://example.invalid/asset',d1]]);
  await db.query("update pg_temp.video_tasks set provider_poll_failures=49 where id='v'");
  await insert('llm_request_attempts','user_id,client_request_id,state,created_at',[[two,'llm_'+two,'running',d2],[two,'internal-stage','succeeded',d2]]);
  await insert('payment_orders','user_id,trade_order_id,type,status,amount,provider_paid_amount,paid_at,refunded_at',
    [[one,'old','cash','refunded',20,20,d0,d2],[one,'new','credits','paid',10,9,d1,null],[two,'never','cash','pending',100,null,null,null],[fixture,'test','cash','paid',300,300,d1,null]]);
  await insert('payment_refund_attempts','trade_order_id,state,provider_refund_amount,completed_at',[['old','completed',20,d2],['new','pending',9,null]]);
  await insert('credit_transactions','user_id,type,amount,created_at,metadata',[[one,'topup',73,d1,{ source:'invitation_reward' }],[one,'topup',12,d1,{source:'admin_manual'}]]);
  async function report(start,end,finance) {
    return (await db.query('select pg_temp.admin_operating_dashboard($1,$2,$3,$4) value',[[one,two,admin],start,end,finance])).rows[0].value;
  }
  const overall=await report('2026-11-01','2026-11-02',true);
  assert.equal(overall.members.total,2); assert.equal(overall.members.formal,1);
  assert.deepEqual([overall.period.newMembers,overall.period.firstFormal],[1,1]);
  assert.deepEqual([overall.period.active,overall.period.creators,overall.period.jobs,overall.period.delivered,overall.period.running],[2,2,2,1,1]);
  assert.deepEqual(overall.days.map(d=>[d.date,d.active,d.jobs,d.finance.net]),[['2026-11-01',1,1,9],['2026-11-02',2,1,-20]]);
  assert.deepEqual([overall.lifetimePaid,overall.period.finance.net,overall.period.finance.payers,overall.period.finance.payments,overall.period.finance.gift,overall.period.finance.manualCredits],[29,-11,1,1,73,12]);
  const locked=await report('2026-11-01','2026-11-02',false);
  assert.ok(locked.lifetimePaid===null && locked.period.finance===null && locked.days.every(d=>d.finance===null));
  const empty=await report('2026-12-01','2026-12-01',true);
  assert.equal(empty.period.active,0); assert.equal(empty.days.length,1); assert.equal(empty.lifetimePaid,29);
  const access=await db.query("select has_function_privilege('authenticated','public.admin_operating_dashboard(text[],date,date,boolean)','EXECUTE') as public_access");
  assert.equal(access.rows[0].public_access,false);
  console.log('PASS · dates, distinct members, first conversion, submission outcomes, refunds, gifts, permissions, empty periods');
} finally {
  await db.query('rollback'); await db.end();
}
