// Local dedicated QA accounts only. No paid call unless --paid-creator-once is supplied.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
export async function main(args){
 const {LOCAL_NAV_ORIGIN:origin,R267_CUSTOMER_TOKEN:token,LOCAL_NAV_ADMIN_TOKEN:other,LOCAL_ACCEPTANCE_USER_ID:owner}=process.env;
 const user=JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER);
 assert.equal(origin,'http://127.0.0.1:5000');assert.equal(user.role,'student');assert.equal(user.id,owner);
 assert.equal(user.displayName,'分镜推送验收');assert.ok(token&&other&&token!==other);
 const root=origin+'/api/business-ip/works';
 async function req(data=null,t=token,expected=200,path=''){
  const res=await fetch(root+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+t,Origin:origin,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(res.status!==expected)throw Error('archive '+(data?.action||'list')+' '+res.status+' expected '+expected);
  return res.json();
 }
 const base={id:randomUUID(),action:'add',revision:0,title:'验收·'+randomUUID().slice(0,8),phase:'文案',text:'栗子第一次睡进新窝。',key:randomUUID()};
 const link='?id='+base.id;
 let created=false;
 try{
  await req(base);created=true;assert.equal((await req(base)).revision,1);
  assert.equal((await req(null,token,200,link)).entries[0].text,base.text);
  await req(null,other,404,link);await req({...base,revision:1,action:'delete'},other,404);
  await req({...base,revision:1,action:'rename',title:'换位置'});
  await req({...base,key:randomUUID(),revision:1},token,409);
  await req({...base,key:randomUUID(),revision:2,phase:'实际发布',text:'我把新窝挪回去了。'});
  const saved=await req(null,token,200,link);assert.equal(saved.entries.length,2);
  assert.equal(saved.title,'换位置');
  await req({...base,action:'remove',revision:3});
  assert.equal((await req(null,token,200,link)).entries[0].phase,'实际发布');
  await req({...base,action:'delete',revision:4});created=false;await req(null,token,404,link);
  console.log('PASS student create, duplicate replay, read, cross-account read/delete denial, rename, stale revision, actual version, remove, delete');
 }finally{
  if(created){const saved=await req(null,token,200,link);await req({...base,action:'delete',revision:saved.revision})}
 }
 if(!args.includes('--paid-creator-once'))return;
 const unique=process.env.IP8_QA_ORDER;
 assert.match(unique,/^ip8-[a-f0-9-]{36}$/);
 const out='.codex-evidence/ip8-close-1229/'+unique;
 await fs.writeFile(out+'.attempt','one request reserved',{flag:'wx'});
 const r=await fetch(origin+'/api/llm',{method:'POST',redirect:'error',signal:AbortSignal.timeout(210000),
 headers:{Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json','Idempotency-Key':unique},
 body:JSON.stringify({agentId:'agent-1780923067268-063x5v',conversationId:'ip8-local-'+randomUUID(),stream:true,client_request_id:unique,messages:[{role:'user',content:'栗子是我家猫。我把新窝挪回了原地，它进去转了一圈就出来了。只写一个发布标题和一句封面大字，别编原因。'}]})});
 const body=await r.text();let text='',billed=false,done=false,code='';
 for(const line of body.split(/\r?\n/)){
  if(!line.startsWith('data:'))continue;
  const row=line.slice(5).trim();if(row==='[DONE]'){done=true;continue}
  try{const e=JSON.parse(row);text+=e.choices?.[0]?.delta?.content||e.content||'';billed||=!!e.billing_complete;if(e.error)code=e.code||'MODEL_ERROR'}catch{}
 }
 if(!r.ok){try{code=JSON.parse(body)?.code||'ERROR'}catch{}}
 const audit={http:r.status,done,billed,code,characters:text.length,hasTitle:text.includes('发布标题'),hasCover:text.includes('封面大字')};
 await fs.writeFile(out+'.json',JSON.stringify({...audit,answer:text.slice(0,600)}));
 console.log(JSON.stringify(audit));assert.ok(r.ok&&done&&text.length&&!code);
}
