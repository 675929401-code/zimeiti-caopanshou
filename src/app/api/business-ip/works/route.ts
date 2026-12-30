import {NextRequest,NextResponse} from 'next/server';
import type {SupabaseClient} from '@supabase/supabase-js';
import {withAuth} from '@/lib/api-middleware';
import {isValidEntry,uuid,type Work,type Entry} from '@/lib/business-ip/creator-work';

type Row=Work & {user_id:string};
type Client=SupabaseClient<{public:{Tables:{business_ip_creator_works:{Row:Row;Insert:Row;Update:Partial<Row>;Relationships:[]}};Views:Record<string,never>;Functions:Record<string,never>}}>;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store',Vary:'Authorization, Cookie'}});
const bad=(error:string,status=400)=>reply({error},status);
const missing=()=>bad('作品已删除或不可访问，请刷新列表。',404);
const conflict=()=>bad('另一处已更新这份作品。请重新读取再保存，当前内容仍可复制。',409);
const unavailable=()=>bad('档案暂时无法读取，请保留草稿稍后重试。',503);
const table='business_ip_creator_works',head='id,title,revision,updated_at';
export async function GET(req:NextRequest){
 return withAuth(req,async(user,client)=>{
  const db=client as unknown as Client;
  const id=req.nextUrl.searchParams.get('id');
  if(id!==null){
   if(!uuid(id))return missing();
   const {data,error}=await db.from(table).select('id,title,revision,updated_at,entries').eq('user_id',user.id).eq('id',id).maybeSingle();
   return error?unavailable():data?reply(data):missing();
  }
  const page=Number(req.nextUrl.searchParams.get('page')||0);
  if(!Number.isSafeInteger(page)||page<0||page>5000)return bad('页码无效');
  const {data,error}=await db.from(table).select(head).eq('user_id',user.id).order('updated_at',{ascending:false}).order('id').range(page*60,page*60+60);
  return error?unavailable():reply({items:data.slice(0,60),more:data.length>60});
 });
}
export async function POST(req:NextRequest){
 return withAuth(req,async(user,client)=>{
  const db=client as unknown as Client;
  if(!req.headers.get('content-type')?.includes('application/json')||Number(req.headers.get('content-length'))>110000)return bad('请缩短保存内容。');
  const b=await req.json().catch(()=>null);
  if(!b||!uuid(b.id)||!Number.isSafeInteger(b.revision)||b.revision<0||!['add','remove','delete','rename'].includes(b.action))return bad('保存参数无效。');
  const now=new Date().toISOString();
  const {data:old,error}=await db.from(table).select('title,revision,entries').eq('user_id',user.id).eq('id',b.id).maybeSingle();
  if(error)return unavailable();
  if(!old&&(b.revision!==0||b.action!=='add'))return missing();
  const title=typeof b.title==='string'?b.title.trim():'';
  if((!old||b.action==='rename')&&(!title||title.length>90||title.includes('\0')))return bad('请填写 1 至 90 个字的作品名。');
  let entries:Entry[]=old?.entries||[];
  if(b.action==='add'){
   if(!isValidEntry(b))return bad('请选择保存阶段，正文限制 16000 字。');
   const saved=entries.find(e=>e.key===b.key);
   if(saved)return saved.phase===b.phase&&saved.text===b.text.trim()?reply({id:b.id,revision:old?.revision}):conflict();
   entries=[...entries,{key:b.key,text:b.text.trim(),phase:b.phase,at:now}];
   if(entries.length>100||Buffer.byteLength(JSON.stringify(entries))>780000)return bad('这份作品已满，请另存为新作品。');
  }
  if(old&&old.revision!==b.revision)return conflict();
  if(b.action==='remove'){
   const next=entries.filter(e=>e.key!==b.key);
   if(!next.length||next.length===entries.length)return bad('请保留至少一份记录，或选择删除整份作品。');
   entries=next;
  }
  const revision=b.revision+1;
  const q=!old?db.from(table).insert({id:b.id,user_id:user.id,title,entries,revision,updated_at:now})
    :(b.action==='delete'?db.from(table).delete():db.from(table).update({entries,title:b.action==='rename'?title:old.title,revision,updated_at:now})).eq('user_id',user.id).eq('id',b.id).eq('revision',old.revision);
  const result=await q.select('id,revision').maybeSingle();
  if(result.error)return result.error.code==='23505'?conflict():unavailable();
  return result.data?reply(result.data):conflict();
 });
}
