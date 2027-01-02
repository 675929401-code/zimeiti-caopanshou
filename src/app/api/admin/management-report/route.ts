import {NextRequest,NextResponse} from 'next/server';
import {authorizeAdminCapability} from '@/lib/server/admin-governance-authority';
import {readBusinessAccounts} from '@/lib/server/business-data-read';
import {buildManagementSummary} from '@/lib/business-management-summary';
import {beijingDateBoundary} from '@/lib/server/beijing-date-boundary';
import {GET as readBilling} from '../revenue/route';
import {GET as readOrders} from '../payment-orders/route';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
export async function GET(request:NextRequest){
 const authorize=async()=>{
  const access=await authorizeAdminCapability(request,'billing.view',{requireStepUp:true,operation:'management_report_read'});
  if(!access.ok)return access;
  if(access.access.adminLevel!=='super_admin')return {ok:false as const,response:reply({error:'经营全览仅限网站已授权最高管理员',code:'MANAGEMENT_SUPER_ADMIN_REQUIRED'},403)};
  const members=await authorizeAdminCapability(request,'members.view',{operation:'management_report_read'});return members.ok?access:members;
 };
 const auth=await authorize();if(!auth.ok)return auth.response;
 const start=request.nextUrl.searchParams.get('start')??'',end=request.nextUrl.searchParams.get('end')??'';
 if([...request.nextUrl.searchParams.keys()].some(k=>!['start','end'].includes(k))||!beijingDateBoundary(start)||!beijingDateBoundary(end,true)||start>end||Date.parse(end)-Date.parse(start)>366*86400000)return reply({error:'请选择有效起止日期，单次最多一年',code:'MANAGEMENT_QUERY_INVALID'},400);
 const source=(pathname:string,params:Record<string,string>)=>{const url=new URL(pathname,request.url);url.search=new URLSearchParams(params).toString();return new NextRequest(url,{headers:request.headers});};
 try{
  async function pages(read:(page:number)=>Promise<{rows:Record<string,unknown>[];total:unknown}>){
   const all:Record<string,unknown>[]=[],seen=new Set<string>();let expected:number|undefined;
   for(let page=1;page<=100;page++){
    const r=await read(page);if(!Number.isSafeInteger(r.total)||Number(r.total)<0||Number(r.total)>10000||expected!==undefined&&r.total!==expected||!Array.isArray(r.rows))throw Error('MANAGEMENT_INCOMPLETE');expected=Number(r.total);
    for(const row of r.rows){if(typeof row.id!=='string'||seen.has(row.id))throw Error('MANAGEMENT_INCOMPLETE');seen.add(row.id);all.push(row);}
    if(all.length===expected)return all;if(!r.rows.length||all.length>expected)throw Error('MANAGEMENT_INCOMPLETE');
   }throw Error('MANAGEMENT_INCOMPLETE');
  }
  const accounts=await pages(async p=>{const r=await readBusinessAccounts(p,100);return {rows:r.users,total:r.totalCount};});
  const billing=await pages(async p=>{const r=await readBilling(source('/api/admin/revenue',{period:'detail',start_date:start,end_date:end,page:String(p),page_size:'100'}));if(!r.ok)throw Error('MANAGEMENT_SOURCE_UNAVAILABLE');const b=await r.json();return{rows:b.records,total:b.totalCount};});
  const orders=await pages(async p=>{const r=await readOrders(source('/api/admin/payment-orders',{page:String(p),pageSize:'100'}));if(!r.ok)throw Error('MANAGEMENT_SOURCE_UNAVAILABLE');const b=await r.json();return{rows:b.orders,total:b.total};});
  const data=buildManagementSummary(accounts,billing,orders,start,end,auth.actor.userId),finalAuth=await authorize();if(!finalAuth.ok)return finalAuth.response;if(finalAuth.actor.userId!==auth.actor.userId)return reply({error:'账户权限已变更，请重新读取'},403);
  const local=process.env.LOCAL_RUNTIME_PROFILE==='local-acceptance';
  return reply({generatedAt:new Date().toISOString(),origin:request.nextUrl.origin,dataEnvironment:local?'local-acceptance':process.env.LOCAL_RUNTIME_PROFILE==='formal-local-shared'?'shared-cloud':'production',writePerformed:false,data});
 }catch{return reply({error:'经营数据未完整取得，未用零代替。请重试或核对原数据源。',code:'MANAGEMENT_SOURCE_INCOMPLETE'},503);}
}
