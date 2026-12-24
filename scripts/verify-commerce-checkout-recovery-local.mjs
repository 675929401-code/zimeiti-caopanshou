// Only synthetic files, local reads and explicitly intercepted browser fixtures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
export async function main(){
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
  const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  const build=fs.readFileSync('.next/BUILD_ID','utf8').trim();
  assert.ok(build&&build===version.buildId);
  const dir=path.resolve('.codex-evidence','checkout-recovery-'+build);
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
      const input='请帮我写一段保温杯的口播稿，突出杯盖';
      const thread=crypto.randomUUID(),jobId=crypto.randomUUID();
      const url=base+'/commerce/agent-chat?conversation='+thread;
      const stats={mode,quotes:0,posts:0,reads:0,closed:0,dialogs:0,stored:false};
      report.reads.push(stats);
      let state='open',quote,owner,accepted=false,allowClose=false;
      const failure=(r,reason)=>{report.blocked.push(reason);save();return r.abort();};
      await ctx.route('**/*',async r=>{
        const req=r.request(),u=new URL(req.url()),api=u.pathname,headers=req.headers();
        if(u.origin!==base)return r.abort();
        const read=['GET','HEAD'].includes(req.method());
        if(read&&api==='/api/commerce/jobs')return r.fulfill({json:{jobs:[]}});
        if(api==='/api/commerce/quotes'&&u.searchParams.has('id')){
          if(!quote||headers['x-commerce-owner-key']!==owner||u.searchParams.get('id')!==quote.id||
            headers['x-commerce-request-id']!==quote.checkout.requestId)return failure(r,'unbound lookup');
          if(read&&u.searchParams.get('recovery')==='1')stats.reads++;
          else if(req.method()==='POST'&&u.searchParams.get('action')==='withdraw'){
            stats.closed++;if(state==='open')state='closed';
          }else return failure(r,'unexpected quote mutation');
          save();
          if(state==='offline')return r.fulfill({status:503,json:{error:'测试断线'}});
          if(state==='closed'||state==='open')return r.fulfill({json:{state}});
          return r.fulfill({json:{state:'submitted',blocked:state==='unknown',job:{
            id:jobId,status:state,input:{kind:'agent',purpose:'agent',prompt:input,conversationId:thread},
            configuration:{quoteId:quote.id},model:quote.model,assetIds:[],createdAt:Date.now(),updatedAt:Date.now(),
          }}});
        }
        if(read)return r.continue();
        if(api==='/api/commerce/quotes'&&req.method()==='POST'&&!u.search){
          stats.quotes++;
          const body=req.postDataJSON();
          const bound=JSON.parse(headers['x-commerce-checkout']||'{}');
          if(!bound.taskId||!bound.requestId||!bound.revision||!headers['x-commerce-owner-key']||
            body.kind!=='agent'||body.conversationId!==thread||!body.prompt.includes('杯盖'))return failure(r,'wrong input');
          if(quote&&(quote.checkout.taskId!==bound.taskId||quote.checkout.requestId===bound.requestId))
            return failure(r,'reused request or changed task');
          owner=headers['x-commerce-owner-key'];
          quote={id:crypto.randomUUID(),checkout:bound,model:{displayName:'隔离脚本模型'},currency:'CNY',
            billingUnit:'per_use',inputFingerprint:'d'.repeat(64),payableTotal:0.05,expiresAt:Date.now()+60000};
          state='open';save();return r.fulfill({status:201,json:{quote}});
        }
        if(api==='/api/commerce/jobs'&&req.method()==='POST'){
          const b=req.postDataJSON();
          stats.posts++;
          if(!quote||!accepted||headers['x-commerce-owner-key']!==owner||b.quoteId!==quote.id||
             b.clientRequestId!==quote.checkout.requestId||b.inputFingerprint!==quote.inputFingerprint||
             Object.keys(b).length!==3)return failure(r,'wrong job or consent');
          state=mode==='light'?'offline':'open';
          save();
          // Simulate an acknowledgement lost after the task POST left the browser.
          return r.abort('connectionreset');
        }
        return failure(r,api);
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(18000);
      const text=p.getByLabel('Agent创作要求',{exact:true}).first();
      const region=p.getByTestId('checkout-recovery');
      const button=name=>region.getByRole('button',{name,exact:true});
      const waitSend=()=>p.waitForFunction(()=>document.querySelector('.ca-conversation button.ca-send:enabled'));
      const step=name=>{report.step=mode+' '+name;save();};
      const pointers=()=>p.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes(':checkout:v1:')).map(k=>JSON.parse(localStorage.getItem(k))));
      p.on('pageerror',e=>report.errors.push({mode,step:report.step,kind:e.name}));
      p.on('dialog',async d=>{
        if(d.message().includes('隔离脚本模型')&&d.message().includes('¥0.0500')){
          stats.dialogs++;if(accepted)return d.accept();
        }else if(d.message().includes('只放弃尚未确认')&&allowClose)return d.accept();
        else report.errors.push({mode,step:report.step,kind:'unexpected dialog'});
        return d.dismiss();
      });
      async function visual(name){
        const geo=await region.evaluate(el=>{
          const rgb=css=>css.match(/\d+/g).slice(0,3).reduce((sum,v,i)=>{
            const c=Number(v)/255;return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
          },0);
          const bg=getComputedStyle(el).backgroundColor,l=rgb(bg),rect=el.getBoundingClientRect();
          const ratio=Math.min(...[...el.querySelectorAll('button,strong,span')].map(item=>{
            const style=getComputedStyle(item),v=rgb(style.webkitTextFillColor||style.color);
            return (Math.max(l,v)+.05)/(Math.min(l,v)+.05);
          }));
          return {mode:document.documentElement.dataset.mode,bg,ratio,width:rect.width,height:rect.height,
            overflow:el.scrollWidth-el.clientWidth,screen:rect.top>=0&&rect.bottom<=innerHeight};
        });
        report.visual.push({name,...geo});save();
        await region.screenshot({path:path.join(dir,name+'.png'),animations:'disabled'});
        assert.equal(geo.mode,mode);assert.ok(geo.screen&&geo.overflow<=1&&geo.ratio>=4.5&&geo.width>400);
      }
      try{
        step('等待脚本模型');
        await p.goto(url,{waitUntil:'domcontentloaded'});await text.waitFor();
        await p.locator('.ca-rail-bottom [aria-label="账户菜单"]').waitFor();
        await p.waitForTimeout(640);
        await text.fill(input);await waitSend();
        step('取消正式报价');
        const cancelled=p.waitForResponse(r=>r.url().includes('action=withdraw'));
        await text.press('Enter');await cancelled;await waitSend();
        assert.equal(stats.dialogs,1);assert.equal(stats.posts,0);
        assert.equal((await pointers()).length,0);assert.equal(await text.inputValue(),input);
        step('确认后断线');
        accepted=true;
        await text.press('Enter');await region.waitFor();
        if(mode==='light')await region.getByText(/暂时无法核实/).waitFor();
        else await button('放弃未确认报价').waitFor();
        assert.equal(stats.posts,1);assert.equal(stats.dialogs,2);
        const saved=await pointers();assert.equal(saved.length,1);
        assert.deepEqual(Object.keys(saved[0]).sort(),['createdAt','kind','quoteId','requestId','taskId']);
        assert.equal(saved[0].quoteId,quote.id);assert.equal(saved[0].requestId,quote.checkout.requestId);
        stats.stored=true;
        step('刷新只查原单');
        const previous=stats.reads;
        state=mode==='light'?'unknown':'open';
        await p.reload({waitUntil:'domcontentloaded'});await region.waitFor();await text.waitFor();
        if(mode==='light')await region.getByText(/结果待核对/).waitFor();
        else await button('放弃未确认报价').waitFor();
        assert.ok(stats.reads>previous);assert.equal(await text.inputValue(),input);
        await visual('recovery-'+mode);
        await waitSend();await text.press('Enter');await p.waitForTimeout(600);
        assert.equal(stats.quotes,2);assert.equal(stats.posts,1);assert.equal(stats.dialogs,2);
        assert.equal((await pointers()).length,1);
        if(mode==='light'){
          step('核对到原任务完成');
          assert.equal(await button('放弃未确认报价').count(),0);
          assert.ok((await region.textContent()).includes(jobId.slice(0,8)));
          state='succeeded';await button('查原任务').click();await region.getByText(/已完成/).waitFor();
          await button('查看原任务').click();
          assert.equal(new URL(p.url()).searchParams.get('conversation'),thread);
        }else{
          step('主动放弃未确认报价');
          allowClose=true;
          await button('放弃未确认报价').click();
          await region.getByText(/这份报价已失效/).waitFor();
          assert.equal(stats.closed,2);
        }
        await visual('resolved-'+mode);
        await button('知道了').click();await region.waitFor({state:'hidden'});
        assert.equal((await pointers()).length,0);assert.equal(stats.posts,1);
        report.checks.push(mode+' cancellation, explicit price, lost ACK, recovery after reload, duplicate blocked, '+(mode==='light'?'original found':'open quote closed'));
      }catch(e){
        report.failed.push({mode,step:report.step,kind:e.name,line:e.stack?.match(/recovery-local.mjs:\d+/)?.[0],
          wait:e.name==='TimeoutError'?e.message.split('\n').find(l=>l.includes('waiting for'))?.slice(0,125):undefined,
          panel:await region.count(),state,goal:await p.getByTestId('creation-route').getAttribute('data-goal',{timeout:1200}).catch(()=>null)});
      }finally{save();await ctx.close();}
    }
    report.passed=!report.failed.length&&!report.errors.length&&!report.blocked.length;
    save();console.log(JSON.stringify({passed:report.passed,failed:report.failed,errors:report.errors,blocked:report.blocked,stats:report.reads}));
    assert.ok(report.passed);
  }finally{await browser.close();}
}
