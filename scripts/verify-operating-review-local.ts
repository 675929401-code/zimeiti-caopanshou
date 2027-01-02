// Local only. Candidate DDL, synthetic events and triage state run inside a rolled-back transaction.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { adminRequirementForRequest, canAccessAdminTab } from "../src/lib/admin-governance";
import { isOperationFault, browserFaultAction } from "../src/lib/operation-fault-policy";
import { cardsReport, faultReport, serviceNotices, jobsReport, modelsReport, ordersReport, retentionReport, timelineReport, type ReviewInput } from "../src/lib/server/operating-review-reports";

const rt=JSON.parse(readFileSync("../../../运行数据/自媒体操盘手/local-data-20260902/config/runtime.json","utf8").replace(/^\uFEFF/u,""));
const settings=rt.ownerConnection;
assert(rt.localOnly && settings.host==="127.0.0.1" && +settings.port===54322 && settings.database==="zimeiti_local");
const db=new pg.Client({...settings,application_name:"review-regression-local",query_timeout:20000});
const input:ReviewInput={start:"2026-12-01",end:"2026-12-31",section:"faults",q:"",side:"",version:"",operation:"",signature:"",page:0,filter:"",group:"",finance:false,source:"all"};
const query=async(sql:string,args:unknown[]=[]) => (await db.query(sql,args)).rows[0]?.v;
async function run(){
  await db.connect();
  try {
    await db.query("begin");
    assert(await query("select inet_server_addr()='127.0.0.1' and inet_server_port()=54322 and current_database()='zimeiti_local' v"));
    if(process.argv.includes("--candidate"))await db.query(readFileSync("supabase/migrations/20261231151000_operating_review.sql","utf8"));
    const trace=randomUUID(),ref=randomUUID(),actor=randomUUID();
    assert.equal(isOperationFault("error",403,"CARD_EXPIRED"),false);
    assert.equal(isOperationFault("error",503),true);
    assert.equal(browserFaultAction("/api/admin/users/private-text","POST"),"admin.users.post");
    assert.equal(canAccessAdminTab("incident-review","admin",["members.view"]),false);
    assert.equal(canAccessAdminTab("incident-review","admin",["logs.view"]),true);
    for(const [path,method,grant,step] of [
      ["incident-review","POST","logs.view",false],["incident-review","PATCH","security.manage",true],
      ["incident-review/export","POST","logs.export",true],["operating-review","POST","members.view",false],
    ] as const){
      const rule=adminRequirementForRequest("/api/admin/"+path,method);
      assert.equal(rule?.permission,grant);assert.equal(rule?.requireStepUp,step);
    }
    assert.equal(await query("select count(*)::int v from pg_proc where proname in ('review_jobs','review_cards','review_orders','review_retention','review_resolve','review_receipts','review_faults') and (has_function_privilege('anon',oid,'EXECUTE') or has_function_privilege('authenticated',oid,'EXECUTE') or not has_function_privilege('service_role',oid,'EXECUTE'))"),0);
    const insert=async(source:string)=>query(`insert into operation_flight_events
      (trace_id,source,domain,operation,phase,outcome,error_code,route,username,summary,metadata,source_version,build_id,created_at)
      values($1,$2,'admin','admin.cami.get','response','error','TEST_REVIEW','/api/admin/cami/secret','test-private','test-private',$3,'R_TEST','build-test',clock_timestamp()) returning id v`,
      [trace,source,{page:"admin",request_id:ref,password:"test-private",billing_state:"charged",signed_url:"test-private"}]);
    await insert("server");await insert("browser");
    const find=async()=>query("select review_faults(current_date,current_date,array[$1::text],false) v",[ref]);
    const faults=await find();
    assert.equal(faults.length,2); assert.equal(faults[0].billing,null);
    assert.equal(faults[0].page,"admin");assert.equal(faults[0].build,"build-test");
    assert.equal(await query("select bool_and(username is null and summary is null and route='/api/admin' and metadata::text not like '%test-private%') v from operation_flight_events where trace_id=$1",[trace]),true);
    const report=faultReport(input,faults);
    assert.equal(report.metrics[0].value,"1");assert.equal(report.total,1);
    assert.equal(report.notices?.length,1);
    assert.equal(report.notices?.[0].title,"卡密操作出现异常");
    assert(!/test-private|admin\.cami|TEST_REVIEW|trace_id|signature/.test(JSON.stringify(report.notices)));
    assert.equal(serviceNotices(faults,Date.now()+60000).length,0);
    const synthetic = {...faults[0],operation:"video.request",code:"FETCH_NETWORK_ERROR"};
    assert.equal(serviceNotices([synthetic,synthetic])[0].title,"视频服务未收到响应");
    assert.equal(serviceNotices([synthetic,synthetic]).length,1);
    const resolve=(stamp:string)=>query("select review_resolve($1,$2,'R_TEST',$3) v",[faults[0].signature,stamp,actor]);
    assert.equal(await resolve(faults[1].recorded),false);
    assert.equal(await resolve(faults[0].recorded),true);
    assert.equal(faultReport(input,await find()).metrics[0].value,"0");
    assert.equal(serviceNotices(await find()).length,0);
    await insert("server");
    assert.equal(faultReport(input,await find()).metrics[1].value,"1");
    assert.equal(serviceNotices(await find()).length,1);
    assert.equal(await resolve(faults[0].recorded),false);
    const members="array(select id::text from users where role<>'admin')";
    const cards=await query("select review_cards('{}',true,'') v");
    const stock=cardsReport(input,cards);
    const redeemed=cards.find((c:{ok:boolean})=>c.ok);
    if(redeemed)assert.match(timelineReport(input,[],[],[],[{...redeemed,assigned:redeemed.used}],[]).note||"",/核销与入账相符/);
    assert.equal(cards.length,await query("select count(*)::int v from cami_codes"));
    assert.equal(stock.metrics.slice(0,5).reduce((n,m)=>n+Number(m.value),0),cards.length);
    assert(!JSON.stringify(cards).includes("redemption_request_key"));
    const orders=await query("select review_orders("+members+",'') v");
    assert.equal(ordersReport(input,orders).total,orders.length);
    assert.equal(new Set(orders.map((o:{id:string})=>o.id)).size,orders.length);
    for(const order of orders){
      const result=await query("select review_orders("+members+",$1) v",[order.id]);
      assert.equal(result.length,1); assert.equal(result[0].state,order.state);
    }
    const jobs=await query("select review_jobs("+members+",current_date-365,current_date,false,false,'',false) v");
    assert(jobs.every((j:Record<string,unknown>)=>!("charged" in j)&&!("profit" in j)&&j.channel==null&&j.model==null));
    const live=await query("select review_jobs("+members+",current_date,current_date,true,true,'',true) v");
    const open=jobsReport({...input,finance:true,filter:"charged"},live);
    assert.equal(open.total,live.filter((j:{billing:string})=>["charged","partial"].includes(j.billing)).length);
    assert(!live.some((j:{state:string})=>["delivered","cancelled"].includes(j.state)));
    const cohort=await query("select review_retention("+members+",current_date,current_date) v");
    assert(cohort.every((m:{d1:boolean|null;d7:boolean|null})=>m.d1===null&&m.d7===null));
    assert.equal(retentionReport(input,[]).metrics[3].value,"样本不足");
    const demo=Array.from({length:20},(_,i)=>({id:String(i),kind:"图片",channel:"test",model:"model",state:i===0?"failed":"delivered",stamp:"2026-01-01T00:00:00Z",end:new Date(Date.parse("2026-01-01T00:00:00Z")+(i+1)*1000).toISOString()}));
    const models=modelsReport({...input,finance:true},demo as Parameters<typeof modelsReport>[1]);
    assert.equal(models.rows[0].cells[3],"95.0%");assert.match(models.rows[0].cells[4],/^19.0 秒/);assert.equal(models.rows[0].cells[6],"待核算");
    console.log("PASS · local rollback, grants, minimization, shared trace, stale resolution, recurrence, inventory, reconciliation, delivery, retention, P95");
  }finally{await db.query("rollback");await db.end();}
}
run().catch(error=>{console.error(error.code||error.name,String(error.message).slice(0,210));process.exitCode=1;});
