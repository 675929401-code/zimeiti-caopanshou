// Read the running site's menus in a fresh local browser. No provider or write request.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
export async function main(){
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN,user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user?.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  assert.ok(version.buildId&&version.buildId===fs.readFileSync('.next/BUILD_ID','utf8').trim());
  const probe=process.env.COMMERCE_HISTORY_STYLE==='local';
  const output=path.resolve('.codex-evidence','history-'+version.buildId+(probe?'-style':''));
  fs.mkdirSync(output,{recursive:true});
  const report={build:version.buildId,version:version.sourceVersion,themes:[],errors:[],blocked:[],passed:false};
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const mode of ['light','dark']){
      const result={mode,surfaces:[]};
      report.themes.push(result);
      const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
      await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
      await ctx.addInitScript(({token,user,mode})=>{
        localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
        localStorage.setItem('user_theme_preference',mode==='dark'?'lattice':'soft-white');
        localStorage.setItem('user_theme_mode_preference',mode);
        localStorage.setItem('user_theme_preference_expires_at',new Date(Date.now()+3600000).toISOString());
      },{token,user,mode});
      const threads=Array.from({length:32},(_,i)=>({id:randomUUID(),title:'桌面会话 '+String(i+1).padStart(2,'0'),messages:[],createdAt:Date.now()-i*100,updatedAt:Date.now()-i*100}));
      const projects=[{id:randomUUID(),name:'咖啡杯',threads:[],createdAt:Date.now(),updatedAt:Date.now()}];
      const tasks=['video','image'].flatMap(kind=>['succeeded','failed','save_failed','unknown'].map((status,i)=>({
        id:randomUUID(),input:{kind,prompt:'样例'+i,requestId:randomUUID()},assetIds:[],createdAt:Date.now(),updatedAt:Date.now(),
        status,model:{displayName:'隔离样例',publicPrice:0}
      })));
      let failOnce=true,failChat=true,changed=0;
      if(probe)await ctx.addInitScript(css=>{
        document.addEventListener('DOMContentLoaded',()=>{
          const el=document.createElement('style');el.textContent=css;document.head.appendChild(el);
        });
      },['member-chat-layout.css','chat-projects.css','video-story-start.css'].map(f=>fs.readFileSync('src/commerce/components/commerce-agent/'+f,'utf8')).join('\n'));
      await ctx.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),method=req.method(),json=body=>route.fulfill({json:body});
        if(url.origin!==base)return route.abort();
        if(url.pathname==='/api/commerce/director-conversations'&&method==='POST'&&req.postDataJSON().action==='open'){
          return json({conversation:{id:req.postDataJSON().id,messages:[],latestScriptMessageId:null,activeJobId:null}});
        }
        if(url.pathname==='/api/commerce/conversations'){
          if(method==='GET')return json({conversations:threads,projects});
          const b=req.postDataJSON(),index=threads.findIndex(t=>t.id===(b.thread||b.id));
          if(index<0)return route.abort();
          if(method==='PATCH'){threads[index].title=b.title;changed++;return json({ok:true});}
          if(method==='DELETE'){
            if(failChat){failChat=false;return route.fulfill({status:409,json:{error:'请稍后再试'}});}
            threads.splice(index,1);changed++;return json({ok:true});
          }
          if(b.action==='move'){projects[0].threads=b.id?[b.thread]:[];changed++;return json({projects});}
        }
        if(url.pathname==='/api/commerce/jobs'){
          if(method==='GET')return json({jobs:tasks});
          const b=req.postDataJSON(),index=tasks.findIndex(t=>t.id===b.id);
          if(index>=0&&b.action==='remove-recent'){
            if(failOnce){failOnce=false;return route.fulfill({status:409,json:{error:'操作失败，请重试'}});}
            tasks.splice(index,1);changed++;return json({removed:b.id});
          }
        }
        if(!['GET','HEAD'].includes(method)){report.blocked.push(url.pathname);return route.abort();}
        return route.continue();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(8500);
      p.on('pageerror',e=>report.errors.push(e.name));
      async function checkInk(locator){
        const stats=await locator.evaluate(e=>{
          const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
          const lum=()=>{const [r,g,b]=[...ctx.getImageData(0,0,1,1).data].slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
          const paint=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1);};
          const parents=[];for(let element=e;element;element=element.parentElement)parents.unshift(element);
          paint('white');parents.forEach(el=>paint(getComputedStyle(el).backgroundColor));
          const bg=lum();paint(getComputedStyle(e).color);const fg=lum();
          return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
        });
        (result.contrast||=[]).push(Number(stats.toFixed(2)));assert.ok(stats>=4.5,'heading contrast '+stats);
      }
      const rail=p.locator('.ca-rail'),panel=p.locator('.cs-agent-flyout:not(.cs-media-flyout)'),history=p.locator('.ca-chat-history');
      const click=async(l,name)=>l.getByRole('button',{name,exact:true}).click();
      const go=async target=>{
        result.step=target;
        await p.goto(base+'/commerce/'+target,{waitUntil:'domcontentloaded'});
        await rail.first().waitFor();
      await p.locator('body[data-commerce-appearance]').waitFor();
      if(await p.locator('body').getAttribute('data-commerce-appearance')!==mode){
        const account=p.locator('.ca-rail [aria-label="账户菜单"]').first();
        await account.click();
        await p.getByRole('switch',{name:'深色模式'}).click();
        await account.click();
      }
      await p.locator('body[data-commerce-appearance="'+mode+'"]').waitFor();

      };
      const hidden=l=>l.waitFor({state:'hidden'}),menu=p.getByRole('menu',{name:'会话操作'});
      async function openMenu(root,title){
        const btn=root.getByRole('button',{name:title+' 的更多操作',exact:true});
        await btn.hover();await btn.click();await menu.waitFor();
        assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['重命名','移动到','删除']);
        const box=await menu.boundingBox();
        assert.ok(box.x>0&&box.y>0&&box.y+box.height<=900);
        assert.equal((await menu.getByRole('menuitem').first().boundingBox()).height,36);
      }
      const choose=text=>menu.getByRole('menuitem',{name:text,exact:true}).click();
      const popup=p.locator('dialog.cp-dialog[open]');
      const testChat=async (side,idx)=>{
        result.step='chat-'+idx;
        await checkInk(side.locator('header').first());
        const title='桌面会话 '+idx,renamed='会话 '+idx;
        await openMenu(side,title);await p.keyboard.press('Escape');await hidden(menu);await side.waitFor();
        await openMenu(side,title);
        await side.screenshot({path:path.join(output,mode+'-'+idx+'-menu.png')});
        await choose('重命名');await popup.getByLabel('会话名称').fill(renamed);await click(popup,'保存');await hidden(popup);
        await openMenu(side,renamed);await choose('移动到');await click(popup,'咖啡杯');await hidden(popup);
        await side.locator('.cp-children .cp-thread').waitFor();
        await openMenu(side,renamed);await choose('移动到');await click(popup,'最近（移出项目）');await hidden(popup);
        await hidden(side.locator('.cp-children .cp-thread'));
        await openMenu(side,renamed);await choose('删除');
        const before=changed;
        await click(popup,'取消');assert.equal(changed,before);await hidden(popup);
        await openMenu(side,renamed);await choose('删除');
        if(failChat){await click(popup,'确认删除');await popup.getByRole('alert').waitFor();assert.equal(changed,before);}
        await click(popup,'确认删除');await hidden(popup);await hidden(side.getByTitle(renamed,{exact:true}));assert.equal(changed,before+1);
        result.surfaces.push({chat:idx,renamed:true,moved:true,cancelled:true,deleted:true});
      };
      await go('toolbox/video-generation?mode=direct');
      const scene=p.locator('.cs-scenes-nav section button').first();
      await scene.waitFor();
      const sizes=await scene.evaluate(e=>{
        const size=t=>Number.parseFloat(getComputedStyle(e.querySelector(t)).fontSize);
        return {row:e.offsetHeight,title:size('b'),note:size('small'),picture:e.querySelector('img').offsetWidth};
      });
      result.sizes=sizes;
      await checkInk(p.locator('.cs-scenes-nav header h2').first());
      const art=p.locator('.ca-preview .vs-view');await art.waitFor();
      const reel=art.locator('video.vs-standby');
      await reel.waitFor();
      await p.waitForFunction(()=>document.querySelector('video.vs-standby')?.readyState>=2);
      assert.ok(await reel.evaluate(el=>el.muted&&el.loop&&!el.controls));
      await art.screenshot({path:path.join(output,mode+'-example.png')});
      await checkInk(art.locator('h2'));
      await p.locator('.cs-scenes-nav').first().screenshot({path:path.join(output,mode+'-video.png')});
      assert.equal(sizes.row,48);assert.ok(Math.abs(sizes.title-13.3333)<.1);assert.equal(sizes.note,10);assert.equal(sizes.picture,32);
      await rail.getByRole('button',{name:'Agent',exact:true}).hover();await panel.waitFor();await panel.hover();
      const first=panel.locator('.cp-thread').first();await first.waitFor();
      result.metrics=await first.evaluate(e=>({row:e.offsetHeight,body:getComputedStyle(e.querySelector('button')).fontSize,header:getComputedStyle(e.closest('aside').querySelector('header')).fontSize,width:e.closest('aside').offsetWidth}));
      assert.deepEqual(result.metrics,{row:36,body:'14px',header:'16px',width:248});
      await testChat(panel,'01');
      await p.mouse.move(710,200);await hidden(panel);
      const recent=p.locator('.ca-task-queue'),d=p.locator('dialog.cs-recent-dialog[open]');
      async function task(kind){
        result.step='tasks-'+kind;
        const rows=recent.locator('.cs-recent-job');
        await rows.first().waitFor();assert.equal(await rows.count(),4);assert.equal(await recent.locator('.ca-recent-actions button[title=删除]').count(),2);
        const r=rows.first(),del=r.locator('.ca-recent-actions button[title=删除]');
        assert.equal((await r.boundingBox()).height,74);
        await r.hover();await recent.screenshot({path:path.join(output,mode+'-'+kind+'-recent.png')});
        assert.ok(await rows.evaluateAll(rows=>rows.every(row=>{
          const c=row.querySelector('.ca-queue-card>div'),box=c.getBoundingClientRect();
          return ['strong','small','em'].every(tag=>getComputedStyle(c.querySelector(tag)).fontSize==='10px')&&
            c.querySelector('em').getBoundingClientRect().right<=box.right+1&&c.querySelector('small').getBoundingClientRect().right<=box.right+1;
        })),'status/time clipped '+kind);
        await del.click();await d.waitFor();
        const before=changed;await click(d,'取消');await hidden(d);assert.equal(before,changed);
        await r.hover();await del.click();
        if(failOnce){await click(d,'确认删除');await d.getByRole('alert').waitFor();assert.equal(await rows.count(),4);}
        await click(d,'确认删除');await hidden(d);assert.equal(changed,before+1);
        await p.reload({waitUntil:'domcontentloaded'});await rows.first().waitFor();assert.equal(await rows.count(),3);
        assert.equal(await rows.locator('button[data-state="succeeded"]').count(),0);
        result.surfaces.push({kind,keptPending:true,removed:true,persisted:true});
      }
      await task('video');
      const dock=p.locator('.cs-studio > .cs-scenes-nav'),hot=rail.getByRole('button',{name:'AI 视频',exact:true});
      await dock.getByTitle('收起场景栏').click();
      await hidden(dock);
      const pop=p.locator('.cs-media-flyout');
      await hot.hover();await pop.waitFor();
      await p.mouse.move(815,330);await hidden(pop);
      await hot.hover();await pop.getByRole('button',{name:'固定面板'}).click();
      await p.mouse.move(815,330);await hidden(pop);await dock.waitFor();
      assert.equal(await dock.count(),1);
      assert.equal(await p.locator('.cs-flyout-spacer').count(),0);
      await dock.getByText('反转带货3.0',{exact:true}).click();
      await p.locator('.ca-editor-heading strong').filter({hasText:'反转带货3.0'}).waitFor();
      await rail.getByRole('button',{name:'AI 图片',exact:true}).click();
      await p.getByLabel('图片创作要求',{exact:true}).waitFor();
      assert.equal(await dock.count(),1);
      await go('toolbox/image-generation');
      await checkInk(p.locator('.cs-scenes-nav header h2').first());
      await p.locator('.cs-scenes-nav').first().screenshot({path:path.join(output,mode+'-image.png')});
      await task('image');
      await go('agent-chat');await history.waitFor();
      await openMenu(history,'桌面会话 32');await p.keyboard.press('Escape');await hidden(menu);
      await testChat(history,'02');
      await p.reload({waitUntil:'domcontentloaded'});await history.locator('.cp-thread').first().waitFor();
      assert.equal(await history.locator('.cp-thread').count(),30);
      await ctx.close();
    }
    assert.deepEqual(report.errors,[]);
    assert.ok(!report.blocked.includes('/api/commerce/jobs')&&!report.blocked.includes('/api/commerce/quotes'));
    report.passed=!probe;report.checksComplete=true;
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(output,'history.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({build:report.build,themes:report.themes.map(t=>[t.mode,t.surfaces.length]),passed:report.passed}));
  }
}
