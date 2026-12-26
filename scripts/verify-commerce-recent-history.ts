import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

async function main(){
  process.env.COMMERCE_DATA_DIR=mkdtempSync(path.join(tmpdir(),'recent-history-'));
  const {get,put,db}=await import('../src/commerce/server/store');
  const {createSession}=await import('../src/commerce/server/auth');
  const api=await import('../src/app/api/commerce/jobs/route');
  const chats=await import('../src/app/api/commerce/conversations/route');
  const base='http://127.0.0.1:5000',owner=randomUUID(),other=randomUUID();
  function session(id:string){return createSession({id,role:'user',name:'test',mainUserId:id});}
  const token=session(owner),otherToken=session(other);
  function request(path:string,body?:object,auth=token,method='POST',origin=base){
    return new Request(base+'/api/commerce/'+path,{method:body?method:'GET',headers:{cookie:'commerce_session='+auth,origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  }
  const hide=(id:string,auth=token,origin=base)=>api.POST(request('jobs',{action:'remove-recent',id},auth,'POST',origin));
  const read=async(path:string)=>{const response=await api.GET(request(path));assert.equal(response.status,200);return (await response.json()).jobs.map((j:{id:string})=>j.id);};
  const visible=async()=>{const res=await chats.GET(request('conversations'));assert.equal(res.status,200);return (await res.json()).conversations.map((v:{id:string})=>v.id);};
  function make(kind:string,status:string,billing='revenue_recorded'){
    const id=randomUUID();
    put('jobs',id,owner,{owner,id,status,model:{kind,displayName:'测试',publicPrice:0},input:{kind,requestId:id,prompt:'杯盖'},assetIds:['asset'],billing:{status:billing}});
    return id;
  }
  function thread(...ids:string[]){
    const id=randomUUID();put('conversations',id,owner,{id,title:'杯盖',messages:ids.map(jobId=>({id:randomUUID(),jobId,role:'user',content:'杯盖'}))});return id;
  }
  try{
    const current=make('video','succeeded'),otherJob=make('image','failed','refunded');
    const initial=get('jobs',current,owner);
    put('assets','asset',owner,{name:'杯盖'});put('billing',current,owner,{amount:1});
    assert.equal((await hide(current,otherToken)).status,400);
    assert.equal((await hide(current,token,'https://invalid.example')).status,403);
    for(const state of ['queued','running','processing','unknown','saving','save_failed']){
      assert.equal((await hide(make('image',state))).status,400);
    }
    for(const bill of ['charged','refund_pending','reconciliation_required','charge_pending','awaiting_result','revenue_pending']){
      assert.equal((await hide(make('video','succeeded',bill))).status,400);
    }
    assert.ok((await read('jobs?view=workspace')).includes(current));
    for(let i=0;i<2;i++)assert.equal((await hide(current)).status,200);
    assert.ok(!(await read('jobs?view=workspace')).includes(current));
    assert.ok((await read('jobs')).includes(current));
    assert.ok((await read('jobs?view=workspace')).includes(otherJob));
    assert.equal((await hide(otherJob)).status,200);
    assert.deepEqual(get('jobs',current,owner),initial);
    assert.deepEqual(get('assets','asset',owner),{name:'杯盖'});
    assert.deepEqual(get('billing',current,owner),{amount:1});
    const a=make('agent','succeeded'),b=make('agent','succeeded'),first=thread(a),mixed=thread(a,b),empty=thread(),project=thread(a);
    put('member-chat-projects',owner,owner,[{id:randomUUID(),name:'样例',threads:[project]}]);
    assert.equal((await hide(a)).status,200);
    const list=await visible();
    assert.ok(!list.includes(first)&&list.includes(mixed)&&list.includes(empty)&&list.includes(project));
    assert.ok(get('conversations',first,owner));
    assert.equal((await chats.PATCH(request('conversations',{id:mixed,title:'新名字'},token,'PATCH'))).status,200);
    assert.equal(get<{title:string}>('conversations',mixed,owner)?.title,'新名字');
    await chats.DELETE(request('conversations',{id:mixed},otherToken,'DELETE'));
    assert.ok((await visible()).includes(mixed));
    assert.equal((await chats.DELETE(request('conversations',{id:mixed},token,'DELETE'))).status,200);
    assert.ok(!(await visible()).includes(mixed));assert.ok(get('jobs',b,owner));
    console.log('PASS owner, origin, pending tasks, billing, retries, full history, mixed conversations, rename and deletion');
  }finally{db().close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
