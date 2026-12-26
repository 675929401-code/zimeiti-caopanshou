// Only synthetic files, local reads and explicitly intercepted browser fixtures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
export async function main(args){
  const root=path.resolve(args.find(v=>v.startsWith('--samples='))?.slice(10)||'');
  assert.ok(root.startsWith(path.resolve('.codex-evidence')+path.sep));
  const original=fs.readFileSync(path.join(root,'原稿.md'),'utf8');
  const revised=fs.readFileSync(path.join(root,'第二版.md'),'utf8');
  const clip=fs.readFileSync(path.join(root,'切片.mp4'));
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
  const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  const build=fs.readFileSync('.next/BUILD_ID','utf8').trim();
  assert.ok(build&&build===version.buildId);
  const dir=path.resolve('.codex-evidence','work-returns-'+build);
  fs.mkdirSync(dir,{recursive:true});
  const report={build,source:version.sourceVersion,checks:[],failed:[],errors:[],blocked:[],reads:[],visual:[],passed:false};
  const save=()=>fs.writeFileSync(path.join(dir,'browser.json'),JSON.stringify(report,null,2));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const mode of ['light','dark']){
      const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
      await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
      await ctx.addInitScript(({token,user,mode})=>{
        localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
        localStorage.setItem('user_theme_preference',mode==='dark'?'lattice':'soft-white');
        localStorage.setItem('user_theme_mode_preference',mode);
        localStorage.setItem('user_theme_preference_expires_at',new Date(Date.now()+3600000).toISOString());
      },{token,user,mode});
      const thread=crypto.randomUUID(),alternate=crypto.randomUUID(),jobId=crypto.randomUUID(),asset=crypto.randomUUID();
      const prompt='只写一份保温杯的分镜脚本，不生成视频';
      const url=base+'/commerce/agent-chat?conversation='+thread;
      const stats={mode,reads:0,saves:0,downloads:0,role:'admin-front-end-fixture'};
      report.reads.push(stats);
      const now=Date.now(),job={id:jobId,input:{kind:'agent',purpose:'agent',conversationId:thread,prompt,references:[]},
        status:'succeeded',assetIds:[],text:original,createdAt:now,updatedAt:now,model:{displayName:'演示编导',publicPrice:1}};
      const conversation={id:thread,title:'保温杯 · 办公桌场景',createdAt:now,updatedAt:now,hasWorks:true,messages:[
        {id:crypto.randomUUID(),role:'user',content:prompt,jobId},{id:crypto.randomUUID(),role:'assistant',content:original,jobId}]};
      const script={original,referenceIds:[],digest:'a'.repeat(64),changes:[]};
      const rows=[{id:jobId,kind:'script',model:'演示编导',status:'succeeded',createdAt:now,files:[],
        billing:'revenue_recorded',amount:.25,quoteId:crypto.randomUUID(),script},
        {id:crypto.randomUUID(),kind:'clip',model:'原片切片',status:'succeeded',createdAt:now-1000,billing:'local',
          files:[{id:asset,name:'保温杯演示切片.mp4',type:'video/mp4'}]},
        {id:crypto.randomUUID(),kind:'video',model:'视频任务',status:'failed',createdAt:now-3000,billing:'refunded',amount:2.5,files:[]},
        {id:crypto.randomUUID(),kind:'video',model:'视频任务',status:'unknown',createdAt:now-4000,billing:'unknown',files:[]}];
      let ownerId='',deny=false;
      const failure=(r,reason)=>{report.blocked.push(reason);save();return r.abort();};
      await ctx.route('**/*',async r=>{
        const req=r.request(),u=new URL(req.url()),api=u.pathname;
        if(u.origin!==base)return r.abort();
        const read=['GET','HEAD'].includes(req.method());
        if(api==='/api/commerce/session'&&read){
          const result=await r.fetch({maxRedirects:0});
          ownerId=(await result.json()).user?.id||'';
          return r.fulfill({response:result});
        }
        if(read&&api==='/api/commerce/jobs')return r.fulfill({json:{jobs:[job]}});
        if(read&&api==='/api/commerce/conversations')return r.fulfill({json:{conversations:[conversation,
          {id:alternate,title:'另一条对话',createdAt:now,updatedAt:now,messages:[{id:'other',content:'这里没有作品',role:'user'}]}],projects:[]}});
        if(read&&api==='/api/commerce/assets')return r.fulfill({json:{assets:[]}});
        if(read&&api==='/api/commerce/assets/'+asset)return r.fulfill({body:clip,contentType:'video/mp4',headers:{'Content-Disposition':'attachment; filename="sample.mp4"'}});
        if(api==='/api/commerce/conversation-works'){
          const requested=u.searchParams.get('thread');
          if(read){
            stats.reads++;
            if(requested!==thread&&requested!==alternate)return failure(r,'unknown conversation');
            return r.fulfill({json:{ownerId:deny?'wrong-owner':ownerId,thread:requested,rows:requested===thread?rows:[]}});
          }
          const body=req.postDataJSON();
          if(!ownerId||body.ownerKey!=='commerce-agent:owner:'+ownerId+':v2'||body.digest!==script.digest||
            body.thread!==thread||body.jobId!==jobId||body.parent!=='original'||body.change.index!==1||
            body.change.value!==revised.split('\n\n')[2]||!body.change.id||script.changes.length)return failure(r,'wrong revision');
          stats.saves++;const change={...body.change,at:Date.now()};
          script.changes.push(change);
          return r.fulfill({json:{ownerId,change}});
        }
        if(read)return r.continue();
        return failure(r,api);
      });
      const p=await ctx.newPage();p.setDefaultTimeout(13000);
      const region=p.getByRole('region',{name:'本对话作品'}),button=name=>region.getByRole('button',{name,exact:true});
      const step=name=>{report.step=mode+' '+name;save();};
      p.on('pageerror',e=>report.errors.push({mode,step:report.step,kind:e.name}));
      p.on('dialog',d=>d.dismiss());
      async function download(link,expected){
        const pending=p.waitForEvent('download');await link.click();
        const file=await pending;assert.ok(fs.readFileSync(await file.path()).equals(Buffer.from(expected)));stats.downloads++;
      }
      async function visual(name){
        await region.evaluate(e=>e.scrollIntoView({block:'center'}));
        const info=await region.evaluate(el=>{
          const style=getComputedStyle(el);
          const rgb=css=>css.match(/\d+/g).slice(0,3).reduce((sum,v,i)=>{
            const c=Number(v)/255;return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
          },0);
          const bg=style.backgroundColor,ink=rgb(style.color),l=rgb(bg),box=el.getBoundingClientRect();
          const ratio=(Math.max(l,ink)+.05)/(Math.min(l,ink)+.05);
          const controls=[...el.querySelectorAll('select,textarea')].map(element=>{
            const cs=getComputedStyle(element);
            const ink=rgb(cs.webkitTextFillColor||cs.color),bg=rgb(cs.backgroundColor);
            return {label:element.getAttribute('aria-label'),contrast:(Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05)};
          });
          return {mode:document.documentElement.dataset.mode,bg,ratio,controls,width:box.width,height:box.height,
            overflow:el.scrollWidth-el.clientWidth,screen:box.left>=0&&box.right<=innerWidth};
        });
        report.visual.push({name,...info});save();
        await region.screenshot({path:path.join(dir,name+'.png'),animations:'disabled'});
        assert.equal(info.mode,mode);assert.ok(info.controls.length&&info.controls.every(v=>v.contrast>=4.5));
        assert.ok(info.screen&&info.overflow<=1&&info.ratio>=4.5&&info.width>400);
      }
      try{
        step('原对话按单读取');
        await p.goto(url,{waitUntil:'domcontentloaded'});await region.waitFor();
        await button('局部修改').waitFor();
        await region.getByText(/已扣款 ¥0.25/).click();
        await region.getByText('任务号 '+jobId).waitFor();
        await region.getByText(/已扣款 ¥0.25/).click();
        await region.getByText(/已退款 ¥2.50/).waitFor();
        await button('查看其余 1 项').click();
        await region.getByText(/请先核对原任务/).waitFor();
        await button('收起较早作品').click();
        await visual('list-'+mode);
        step('下载原稿和剪辑');
        await download(button('下载此版'),original);
        await download(region.getByRole('link',{name:'下载作品'}),clip);
        step('第二镜，草稿刷新，另存');
        await button('局部修改').click();
        const field=region.getByLabel('修改这一段');
        await region.getByLabel('修改位置').selectOption('1');
        assert.equal(await field.inputValue(),original.split('\n\n')[2]);
        await field.fill(revised.split('\n\n')[2]);
        await p.reload({waitUntil:'domcontentloaded'});
        await field.waitFor();assert.equal(await field.inputValue(),revised.split('\n\n')[2]);
        await visual('edit-'+mode);await button('另存新版').click();
        await region.getByText(/查看改动/).click();
        await region.locator('del').waitFor();assert.equal(await region.locator('ins').innerText(),revised.split('\n\n')[2]);
        await visual('diff-'+mode);
        step('重开原会话，版本切换');
        await p.reload({waitUntil:'domcontentloaded'});
        await region.getByText(/查看改动/).waitFor();
        await download(button('下载此版'),revised);
        await region.getByLabel('脚本版本').selectOption('0');
        await download(button('下载此版'),original);
        await region.getByLabel('脚本版本').selectOption('1');
        step('切换会话和账号校验');
        await p.goto(base+'/commerce/agent-chat?conversation='+alternate,{waitUntil:'domcontentloaded'});
        await p.getByText('这里没有作品',{exact:true}).first().waitFor();await p.waitForTimeout(350);
        assert.equal(await region.count(),0);
        deny=true;await p.goto(url,{waitUntil:'domcontentloaded'});await region.getByText(/登录账号已变化/).waitFor();
        assert.equal(await button('下载此版').count(),0);
        deny=false;await button('刷新作品').click();await button('带到视频草稿').waitFor();
        step('使用新版，不发送');
        await button('带到视频草稿').click();
        await p.waitForURL(u=>u.pathname.includes('video-generation'));
        await p.waitForFunction(value=>[...document.querySelectorAll('textarea')].some(t=>t.value===value),revised);
        await p.getByRole('button',{name:'回原对话',exact:true}).click();
        await region.getByText(/查看改动/).waitFor();
        assert.equal(stats.saves,1);assert.equal(stats.downloads,4);
        report.checks.push(mode+' revisions, exact original and revision, clip bytes, billing states, session restore, thread and owner switch, video draft round trip without submission');
      }catch(e){
        report.failed.push({mode,step:report.step,kind:e.name,line:e.stack?.match(/returns-local.mjs:\d+/)?.[0],
          wait:e.name==='TimeoutError'?e.message.split('\n').find(l=>l.includes('waiting for'))?.slice(0,120):undefined,
          panel:await region.count(),route:new URL(p.url()).pathname});
      }finally{save();await ctx.close();}
    }
    report.passed=!report.failed.length&&!report.errors.length&&!report.blocked.length;
    save();console.log(JSON.stringify({passed:report.passed,failed:report.failed,errors:report.errors,blocked:report.blocked,stats:report.reads}));
    assert.ok(report.passed);
  }finally{await browser.close();}
}
