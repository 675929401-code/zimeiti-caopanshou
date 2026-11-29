import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const runtime=JSON.parse((await readFile(process.env.LOCAL_ACCEPTANCE_RUNTIME_PATH ||
  "F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json","utf8")).replace(/^\uFEFF/,""));
assert.equal(runtime.localOnly,true);
const {host,port,database}=runtime.ownerConnection;
assert.deepEqual([host,Number(port),database],["127.0.0.1",54322,"zimeiti_local"]);
const targetDatabase=process.env.WHITE_LABEL_ACCEPTANCE_DB || database;
assert.ok(["zimeiti_local","wl_qa_44f4c47d"].includes(targetDatabase));
const db=new pg.Client({host,port,database:targetDatabase,user:"postgres",password:runtime.postgresPassword});
const digest=s=>createHash("sha256").update(s).digest("hex");
const rpc=async(name,args)=>(await db.query("select public."+name+"("+args.map((_,i)=>"$"+(i+1)).join(",")+") as result",args)).rows[0].result;
const actor=randomUUID(), key=()=>randomUUID();
async function publishedSite() {
  const domain=randomUUID()+".example.cn";
  const draft=await rpc("save_white_label_site_draft",[{profileId:null,expectedRevision:0,brandName:"品牌"+domain.slice(0,6),
    brandShortName:"",brandSlogan:"",brandDescription:"",contact:{name:"",wechat:"",phone:"",email:""},assetIds:{},
    appearance:{companyName:"",publicName:"",welcomeMessage:"",primary:"#18404A",accent:"#785839",font:"editorial",layout:"compact"},
    domain:{requestedHostname:domain,asciiHostname:domain,unicodeHostname:domain,expectedTxtName:"_zimeiti-domain-verification."+domain},tokenHash:digest(domain)},actor,key()]);
  const verified=await rpc("record_white_label_site_verification",[draft.profileId,draft.revision,true,digest("txt"),digest(domain),"local-transaction","",actor,key()]);
  const release=await rpc("publish_white_label_draft_atomic",[draft.profileId,verified.revision,actor,key()]);
  return {id:draft.profileId,domain,revision:release.revision,release:release.publishedReleaseId};
}
let serial=0;
const register=async(site,code,phone,ip="192.0.2."+ ++serial)=>{
  // Each browser signup starts a new transaction with fresh permission projection context.
  await db.query("select set_config('app.member_permission_origin','',true)");
  return rpc("register_site_member_atomic",[site?.domain ?? null,site?.release ?? null,ip,phone+"@qq.com",phone,"user_"+phone,
  digest("in-transaction only"),"学员"+phone.slice(-2),code,randomUUID(),ip ? digest(ip).slice(0,16):null,null]);
};
const roster=async(partner,site=null)=>(await db.query("select id from public.white_label_member_roster($1,$2,'') order by id",[partner,site])).rows.map(r=>r.id);
await db.connect();
try{
  await db.query("begin");
  const one=await publishedSite(),two=await publishedSite(),three=await publishedSite();
  const a=randomUUID(),b=randomUUID();
  await db.query("insert into public.white_label_partners(id,name) values($1::uuid,$1::text),($2::uuid,$2::text)",[a,b]);
  await db.query("insert into public.white_label_partner_sites(profile_id,partner_id) values($1,$4),($2,$4),($3,$5)",[one.id,two.id,three.id,a,b]);
  const inviter=randomUUID();
  await db.query("insert into public.users(id,username,password_hash,display_name,role,credits,cash_balance,is_active,status,member_status,member_expires_at,allowed_categories) values ($1,$2,$3,'临时邀请人','student',0,0,true,'active','active',now()+interval '2 days','[]') on conflict (id) do nothing",[inviter,"invite_"+inviter,digest(inviter)]);
  const ids=[];
  for(const site of [one,two,three]){
    const code=randomUUID().slice(0,8).toUpperCase();
    await db.query("insert into public.invitation_codes(user_id,code,is_used,is_permanent) values($1,$2,false,false)",[inviter,code]);
    const phone="18"+String(Math.floor(Math.random()*1e9)).padStart(9,"0");
    const cross=await register({...site,domain:"not-this-brand.example.cn"},code,phone);
    assert.equal(cross.code,"WHITE_LABEL_SOURCE_UNAVAILABLE");
    const member=await register(site,code,phone);
    assert.equal(member.ok,true,JSON.stringify({code:member.code}));
    ids.push(member.user.id);
    assert.equal((await register(site,code,phone)).ok,false);
  }
  assert.deepEqual(await roster(a),ids.slice(0,2).sort());assert.deepEqual(await roster(b),[ids[2]]);
  assert.deepEqual(await roster(a,three.id),[]);assert.deepEqual(await roster(null,two.id),[ids[1]]);
  for(const id of [ids[0],ids[0],ids[2]]){
    const k=key();await db.query("insert into public.llm_request_attempts(record_id,user_id,client_request_id,payload_fingerprint,state) values($1,$2,$3,$1,'running')",[digest(k),id,"llm_"+k]);
  }
  for(const [partner,expectedMembers,jobs] of [[a,2,2],[b,1,1]]){
    const report=(await db.query("select public.admin_operating_dashboard($1,(now() at time zone 'Asia/Shanghai')::date,(now() at time zone 'Asia/Shanghai')::date,false) report",[await roster(partner)])).rows[0].report;
    assert.equal(report.members.total,expectedMembers);assert.equal(report.period.newMembers,expectedMembers);
    assert.equal(report.period.jobs,jobs);assert.equal(report.period.creators,1);assert.equal(report.period.active,1);
  }
  const admin=(await db.query("select id from users where role='admin' and is_active and status='active' limit 1")).rows[0].id;
  const freshPartner=randomUUID();
  await rpc("white_label_save_bound_partner",[freshPartner,0,freshPartner,"","","",inviter]);
  assert.ok((await db.query("select * from white_label_operator_directory($1)",[inviter])).rows.some(r=>r.partner_id===freshPartner));
  await db.query("insert into white_label_partner_operators(partner_id,user_id) values($1,$2)",[a,inviter]);
  const phone=()=>"17"+String(Math.floor(Math.random()*1e9)).padStart(9,"0");
  const newCode=async()=>{const code=randomUUID().slice(0,8).toUpperCase();await db.query("insert into invitation_codes(user_id,code,is_used,is_permanent) values($1,$2,false,false)",[inviter,code]);return code;};
  async function receipt(result,state,amount) {
    assert.equal(result.ok,true,JSON.stringify(result.code));
    const row=(await db.query("select r.state,r.amount,u.credits,r.receipt from registration_reward_outcomes r join users u on u.id=r.user_id where r.user_id=$1",[result.user.id])).rows[0];
    const runs=await db.query("select result->>'code' code,result->>'detail' detail,result->>'risk_reasons' reasons from member_package_automation_runs where user_id=$1",[result.user.id]);
    assert.deepEqual([row.state,Number(row.amount),Number(row.credits)],[state,amount,amount],JSON.stringify(runs.rows));
    assert.equal(Boolean(row.receipt),state==="sent");
  }
  await db.query("set local role service_role");
  assert.ok((await db.query("select * from white_label_operator_directory($1)",[inviter])).rows.some(x=>x.profile_id===one.id));
  await db.query("reset role");
  await rpc("save_white_label_registration_settings",[one.id,0,admin,true,false,"lattice"]);
  const open=await register(one,"",phone(),"198.51.100.10");await receipt(open,"sent",200);
  assert.equal((await register(two,"",phone())).code,"INVITATION_REQUIRED");
  await receipt(await register(null,"",phone(),"198.51.100.10"),"same_ip",0);
  const duplicate=await register(two,await newCode(),phone(),"198.51.100.10");
  await receipt(duplicate,"same_ip",0);
  await receipt(await register(null,"",phone(),null),"unverified_ip",0);
  await receipt(await register(null,await newCode(),phone(),null),"unverified_ip",0);
  const existing=await db.query("select enabled,configured_by from member_package_automation_settings where automation_key='invited_registration_welcome'");
  assert.equal(existing.rows[0]?.enabled,true,"enable the main welcome campaign in the acceptance database");
  // Exercise normal automation without applying invite velocity thresholds to independent fixtures.
  const cleanInviter=randomUUID();
  await db.query("insert into users(id,username,password_hash,display_name,role,is_active,status,member_status,member_expires_at) values($1,$1,'x','邀请学员','student',true,'active','active',now()+interval '2 days')",[cleanInviter]);
  async function invited(ip) {
    const code=randomUUID().slice(0,8).toUpperCase();
    await db.query("insert into invitation_codes(user_id,code,is_used,is_permanent) values($1,$2,false,false)",[cleanInviter,code]);
    return register(null,code,phone(),ip);
  }
  await receipt(await invited("198.51.100.22"),"sent",1000);
  await receipt(await register(one,"",phone(),"198.51.100.22"),"same_ip",0);
  await db.query("update member_package_automation_settings set enabled=false where automation_key='invited_registration_welcome'");
  const pending=await invited("198.51.100.23");await receipt(pending,"reserved",0);
  async function approve(uid){
    return (await db.query("select assign_member_package_atomic($1::text,$2::text,i.id,p.profile_key,p.version,p.name,p.membership_status,coalesce(p.duration_days,0),p.credits,p.cash_amount,p.feature_navigation_keys,p.agent_navigation_keys,a.revision,$3::text,'主站人工发放') res from invitation_records i join member_permission_assignments a on a.user_id=i.invitee_id::text cross join member_permission_profiles p where i.invitee_id::text=$2 and p.profile_key='trial_member' and p.is_active and p.is_selectable",[admin,uid,'wl-manual-'+uid])).rows[0].res;
  }
  const manual=await approve(pending.user.id);assert.equal(manual.success,true,JSON.stringify(manual));await receipt(pending,"sent",1000);
  await db.query("savepoint ip_guard");
  await db.query("update invitation_records set automatic_trial_eligible=true,risk_status='cleared' where invitee_id=$1",[duplicate.user.id]);
  await assert.rejects(()=>approve(duplicate.user.id),/REGISTRATION_REWARD_SAME_IP/);
  await db.query("rollback to savepoint ip_guard");await receipt(duplicate,"same_ip",0);
  await db.query("savepoint denied");
  await assert.rejects(()=>rpc("save_white_label_registration_settings",[three.id,0,inviter,false,false,null]),/SCOPE_DENIED/);
  await db.query("rollback to savepoint denied");
  await rpc("set_white_label_site_access",[one.id,one.revision,true,actor,key()]);
  assert.equal((await register(one,"unused","18000000000")).code,"WHITE_LABEL_SOURCE_UNAVAILABLE");
  assert.equal((await roster(a)).length,5);
  const exposed=(await db.query("select has_table_privilege('anon','public.white_label_registrations','SELECT') or has_function_privilege('authenticated','public.white_label_member_roster(uuid,uuid,text)','EXECUTE') as exposed")).rows[0].exposed;
  assert.equal(exposed,false);
  console.log("PASS · 2 partners / 3 published sites / 3 attributed registrations, one-time invitation, cross-site rejection, member and creation counts, pause, bound login, operator scope, optional invite, central 200/1000 grants and wallet receipts, automatic and manual, shared IP across channels, unavailable IP, repeated phones, operator scope. Fixtures rolled back on exit.");
} finally {await db.query("rollback");await db.end();}
