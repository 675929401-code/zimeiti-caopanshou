import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { shanghaiToday, validDashboardRange } from "@/lib/operating-dashboard";
import { reviewIdPattern, type ReviewReport, type ReviewOverview } from "@/lib/operating-review";
import { canViewAdminMemberBilling } from "@/lib/admin-member-data-boundary";
import { readFlightRuntimeIdentity } from "@/lib/operation-flight-recorder";
import { operatingRoster } from "./operating-roster";
import { appendAdminGovernanceAudit, authorizeAdminCapability, readAdminStepUpSnapshot } from "./admin-governance-authority";
import { cardBuckets, jobBuckets, serviceNotices, cardsReport, faultReport, jobsReport, modelsReport, ordersReport, retentionReport, timelineReport,
  type Order,type Card,type Job,type Member,type Fault } from "./operating-review-reports";

const search = z.object({
  section:z.enum(["overview","summary","orders","jobs","cards","models","retention","faults","lookup"]),
  start:z.string().length(10),end:z.string().length(10),source:z.enum(["all","main","partner"]).default("all"),
  q:z.string().max(160).default(""),filter:z.string().max(32).default(""),group:z.string().max(400).default(""),
  page:z.number().int().min(0).max(1000000).default(0),finance:z.boolean().default(false),
  side:z.string().max(8).default(""),operation:z.string().max(80).default(""),signature:z.string().max(64).default(""),version:z.string().max(260).default(""),
}).strict();
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const denied=()=>reply({error:"当前权限或解锁状态不足，请重新核对。"},403);

export async function review(request:NextRequest,mode:"dashboard"|"incidents"|"export") {
  const exporting=mode==="export";
  const permission=exporting?"logs.export":mode==="incidents"?"logs.view":"members.view";
  const auth=await authorizeAdminCapability(request,permission,{requireStepUp:exporting,operation:"review_"+mode});
  if(!auth.ok)return auth.response;
  const has=(key:string)=>auth.access.permissionKeys.includes(key);
  const ready=async(key:string)=>has(key)&&(await readAdminStepUpSnapshot(request,auth.actor.userId,key)).status==="ready";
  try{
    const parsed=search.safeParse(await request.json().catch(()=>null));
    if(!parsed.success||!validDashboardRange(parsed.data.start,parsed.data.end))return reply({error:"请核对统计范围。"},400);
    const input=parsed.data;
    const {section,source,q}=input;
    if((mode!=="dashboard"&&!["faults","lookup"].includes(section))||(exporting&&section!=="faults"))return denied();
    if(section==="lookup"?!reviewIdPattern.test(q):!!q)return reply({error:"请只输入完整的系统编号。"},400);
    const logs=has("logs.view")&&source==="all";
    const members=has("members.view");
    if((mode!=="dashboard"||section==="faults")&&!logs)return denied();
    const finance=!exporting&&members&&input.finance&&canViewAdminMemberBilling(auth.access)&&await ready("billing.view");
    const cards=finance&&await ready("cards.manage");
    const models=members&&has("models.view");
    if((section==="cards"&&!cards)||(section==="orders"&&!finance)||(section==="models"&&!models))return denied();
    input.finance=finance;
    const db=getSupabaseAdminClient();
    const ids=members&&section!=="faults"?await operatingRoster(source):[];
    const bounds={p_start:input.start,p_end:input.end};
    async function rows<T>(name:string,args:Record<string,unknown>):Promise<T[]> {
      const {data,error}=await db.rpc("review_"+name,args);
      if(error||!Array.isArray(data)) throw Error("review_"+name);
      return data;
    }
    const orders=()=>rows<Order>("orders",{p_members:ids,p_q:q});
    const jobs=(live:boolean)=>rows<Job>("jobs",{p_members:ids,p_finance:finance,p_models:models,p_live:live,p_q:q,...bounds});
    const inventory=()=>rows<Card>("cards",{p_members:ids,p_all:source==="all",p_q:q});
    const faults=(refs:string[]=[])=>rows<Fault>("faults",{...bounds,p_refs:refs,p_finance:finance});
    const audit=(action:string)=>appendAdminGovernanceAudit({actorId:auth.actor.userId,actorLevel:auth.access.adminLevel,
      action,permissionKey:permission,request,result:"allowed",resource:section,metadata:{source,finance}});
    if (section === "overview") {
      // Isolate failures. Missing, locked and true zero values have distinct renderings.
      const safe = <T,>(pending: Promise<T>) => pending.catch(() => null);
      const now = Date.now();
      const since = now - 60 * 60 * 1000;
      const [payments, tasks, stock, membersInRange, requests, incidents] = await Promise.all([
        finance ? safe(orders()) : undefined,
        safe(jobs(true)),
        cards ? safe(inventory()) : undefined,
        safe(rows<Member>("retention",{p_members:ids,...bounds})),
        models ? safe(rows<Job>("jobs",{p_members:ids,p_finance:false,p_models:false,p_live:false,p_q:"",...bounds})) : undefined,
        logs ? safe(rows<Fault>("faults",{p_start:shanghaiToday(since),p_end:shanghaiToday(now),p_refs:[],p_finance:false})) : undefined,
      ]);
      const pending = payments?.filter(o => o.state === "unsettled") ?? [];
      const queue = tasks && jobBuckets(tasks,finance).sets;
      const buckets = stock && cardBuckets(input,stock);
      function retained(field:"d1"|"d7") {
        const observed = membersInRange?.filter(m => m[field] != null);
        return observed?.length ? observed.filter(m => m[field]).length / observed.length : null;
      }
      const overview: ReviewOverview = {
        at: new Date(now).toISOString(), finance,
        orders: payments && { pending:pending.length, amount:pending.reduce((n,o)=>n+o.amount,0),
          refunds:payments.filter(o=>o.state==="refund").length },
        jobs: queue && { overdue:queue.timeout.length, charged:queue.charged?.length },
        cards: buckets && { redeemed:buckets.redeemed.length, available:buckets.available.length, soon:buckets.soon.length },
        retention: membersInRange && {registered:membersInRange.length, created:membersInRange.filter(m=>m.first).length,
          nextDay:retained("d1"), week:retained("d7") },
        models: requests && {delivered:requests.filter(j=>j.state==="delivered").length,
          failed:requests.filter(j=>j.state==="failed").length},
        notices: incidents && serviceNotices(incidents,since),
      };
      return reply(overview);
    }
    let report:ReviewReport;
    if(section==="lookup"){
      if(!await audit("operation_lookup"))return reply({error:"查询审计暂不可用。"},503);
      const [j,o,c,r]=await Promise.all([members?jobs(false):[],finance?orders():[],cards?inventory():[],
        members?rows<Job>("receipts",{p_members:ids,p_q:q}):[]]);
      const refs=[q,...j.map(x=>x.trace),...o.map(x=>x.link),...c.map(x=>x.trace),...r.map(x=>x.trace)].filter((s):s is string=>!!s);
      report=timelineReport(input,logs?await faults(refs):[],j,o,c,r);
    }else if(section==="faults"){
      const events=await faults();
      if(exporting){
        if(!await ready("logs.export")||!await audit("incident_export"))return denied();
        const selected=events.filter(f=>(!input.side||(f.side==="admin"?"管理端":"用户端")===input.side)
          &&(!input.operation||input.operation===f.operation)&&(!input.signature||input.signature===f.signature)
          &&(!input.version||input.version===(f.version||"未知版本")+" / "+(f.build||"未知构建")));
        const data=selected.map(f=>({id:f.id,trace:f.trace,source:f.source,side:f.side,operation:f.operation,
          phase:f.phase,code:f.code,signature:f.signature,version:f.version,build:f.build,stamp:f.stamp,duration:f.duration}));
        return new NextResponse(JSON.stringify(data),{headers:{"Content-Type":"application/json","Content-Disposition":"attachment; filename=incident-events.json","Cache-Control":"private, no-store"}});
      }
      report=faultReport(input,events);
    }else if(section==="orders")report=ordersReport(input,await orders());
    else if(section==="jobs")report=jobsReport(input,await jobs(true));
    else if(section==="cards")report=cardsReport(input,await inventory());
    else if(section==="retention")report=retentionReport(input,await rows<Member>("retention",{p_members:ids,...bounds}));
    else if(section==="models")report=modelsReport(input,await jobs(false));
    else{
      const [o,j,f]=await Promise.all([finance?orders():[],jobs(true),logs?faults():[]]);
      const metrics=[...(finance?ordersReport(input,o).metrics:[]),...jobsReport(input,j).metrics.filter(m=>m.id==="timeout"||m.id==="charged"),
        ...(logs?faultReport(input,f).metrics.filter(m=>m.id!=="fixed"):[])];
      report={at:new Date().toISOString(),metrics,total:0,page:0,rows:[],headers:[],hint:""};
    }
    report.flags={finance,resolve:logs&&has("security.manage"),download:logs&&has("logs.export")};
    return reply(report);
  }catch {
    return reply({error:"明细暂时读取失败，请重新读取。"},503);
  }
}

export async function resolveIncident(request: NextRequest){
  const auth=await authorizeAdminCapability(request,"security.manage",{requireStepUp:true,operation:"incident_resolve"});
  if(!auth.ok)return auth.response;
  if(!auth.access.permissionKeys.includes("logs.view")||auth.stepUp?.status!=="ready")return denied();
  const parsed=z.object({signature:z.string().regex(/^[0-9a-f]{64}$/),seen:z.string().datetime({offset:true})}).strict().safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return reply({error:"故障标识无效。"},400);
  const version=readFlightRuntimeIdentity().sourceVersion;
  if(!version)return reply({error:"运行版本待确认，暂不能标记修复。"},503);
  const {signature,seen}=parsed.data;
  if(!await appendAdminGovernanceAudit({actorId:auth.actor.userId,actorLevel:auth.access.adminLevel,action:"incident_resolve",
    permissionKey:"security.manage",resource:signature,result:"allowed",request,metadata:{version}}))return reply({error:"审计暂不可用。"},503);
  const {data,error}=await getSupabaseAdminClient().rpc("review_resolve",{p_signature:signature,p_seen:seen,p_version:version,p_actor:auth.actor.userId});
  if(error)return reply({error:"处理状态暂不可用。"},503);
  if(data!==true)return reply({error:"有更新的故障或状态已变，请刷新后核实。"},409);
  return reply({success:true,version});
}
