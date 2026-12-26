// Archive known, settled local smoke-test jobs in the recent view only.
// The full task, wallet record and work remain addressable. Never match by title.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';
const base='http://127.0.0.1:5000';
export async function main(){
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN,user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user?.id);
  const ids=new Set((process.env.COMMERCE_LOCAL_PROOF_BUILDS||'').split(','));
  const proofs=[];
  for(const id of ids){
    assert.match(id,/^[a-zA-Z0-9_-]{10,80}$/);
    const baseFolder=path.resolve('.codex-evidence','menu-'+id);
    for(const [suffix,brief] of [['',''],['transfer','spoken-transfer-v1'],['original','spoken-original-v1'],['revision','spoken-revision-v1']]){
      const folder=path.join(baseFolder,suffix);
      if(!fs.existsSync(folder))continue;
      for(const name of fs.readdirSync(folder).filter(file=>/^(agent|scene|director|image)\.[a-z0-9-]+\.json$/.test(file))){
        const r=JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'));
        if(!r.job||!r.quote||!r.question||r.key+'.json'!==name||!(r.readback||r.key.startsWith('image.')&&r.downloaded>0&&r.stage==='complete')||!['not_charged','revenue_recorded','refunded'].includes(r.billing))continue;
        if(brief&&(r.briefId!==brief||r.key!=='director.ecommerce-spoken-selling'))continue;
        proofs.push(r);
      }
    }
  }
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
      const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
      await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
      await ctx.addInitScript(({token,user,mode})=>{
        localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
        localStorage.setItem('user_theme_preference',mode==='dark'?'lattice':'soft-white');
        localStorage.setItem('user_theme_mode_preference',mode);
        localStorage.setItem('user_theme_preference_expires_at',new Date(Date.now()+3600000).toISOString());
      },{token,user,mode:'light'});

    await ctx.route('**/*',route=>{
      const req=route.request();
      return new URL(req.url()).origin===base&&['GET','HEAD'].includes(req.method())?route.continue():route.abort();
    });
    const p=await ctx.newPage();
    await p.goto(base+'/commerce',{waitUntil:'domcontentloaded'});
    await p.locator('.ca-rail:visible').first().waitFor({timeout:20000});
    const get=async path=>{
      const r=await ctx.request.get(base+'/api/commerce/'+path,{maxRedirects:0});
      assert.equal(r.status(),200);
      return r.json();
    };
    const all=async()=>new Map((await get('jobs')).jobs.map(j=>[j.id,j]));
    const recent=async()=>new Set((await get('jobs?view=workspace')).jobs.map(j=>j.id));
    const jobs=await all(),before=await recent(),{conversations,projects}=await get('conversations');
    const threads=new Set(projects.flatMap(p=>p.threads));
    const archive=process.env.COMMERCE_ARCHIVE_SETTLED==='1',verified=[],skipped=[];
    // Only a known original plus its single, independently settled revision may
    // share a thread. A third job or even one unbound message stops archiving.
    const settled=new Map(proofs.map(proof=>[proof.job,proof]));
    const validPair=thread=>{
      const ids=[...new Set(thread.messages.map(m=>m.jobId))];
      if(ids.length!==2||!ids.every(Boolean))return false;
      const pair=ids.map(id=>settled.get(id));
      const original=pair.find(r=>r?.briefId==='spoken-cup-v1');
      const edit=pair.find(r=>r?.briefId==='spoken-revision-v1');
      if(!original||!edit||edit.originalJob!==original.job||original.build!==edit.build)return false;
      return pair.some(r=>thread.title===r.question.slice(0,32))&&pair.every(r=>{
        const job=jobs.get(r.job);
        return r.conversation===thread.id&&r.key==='director.ecommerce-spoken-selling'&&
          job?.status==='succeeded'&&job.billing?.status===r.billing&&job.configuration?.quoteId===r.quote&&
          job.input.conversationId===thread.id&&job.input.prompt===r.question;
      });
    };
    for(const proof of proofs){
      const j=jobs.get(proof.job);
      if(!j||!['succeeded','failed'].includes(j.status)||j.billing?.status!==proof.billing||j.configuration?.quoteId!==proof.quote||j.input.prompt!==proof.question){
        skipped.push(proof.key);continue;
      }
      const thread=conversations.find(c=>c.messages.some(m=>m.jobId===j.id));
      const single=thread&&thread.messages.every(m=>m.jobId===j.id)&&thread.title===j.input.prompt.slice(0,32);
      if(thread&&(threads.has(thread.id)||(!single&&!validPair(thread)))){
        skipped.push(proof.key);continue;
      }
      if(j.input.kind==='agent'&&before.has(j.id)&&(!thread||thread.id!==(proof.conversation||proof.thread))){
        skipped.push(proof.key);continue;
      }
      if(archive&&before.has(j.id)){
        const response=await ctx.request.post(base+'/api/commerce/jobs',{data:{id:j.id,action:'remove-recent'},headers:{origin:base},maxRetries:0,maxRedirects:0});
        assert.equal(response.status(),200);
        assert.equal((await response.json()).removed,j.id);
      }
      verified.push(j.id);
    }
    const after=await recent(),originals=await all(),chats=(await get('conversations')).conversations;
    for(const id of verified){
      if(archive)assert.ok(!after.has(id)&&!chats.some(t=>t.messages.some(m=>m.jobId===id)));
      assert.equal(originals.get(id)?.billing?.status,jobs.get(id).billing.status);
      assert.deepEqual(originals.get(id)?.assetIds,jobs.get(id).assetIds);
    }
    console.log(JSON.stringify({archive,proofs:proofs.length,verified:verified.length,changed:verified.filter(id=>before.has(id)&&!after.has(id)).length,skipped}));
  }finally{await browser.close();}
}
