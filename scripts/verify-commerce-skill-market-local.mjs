// Local Chrome with a read-only platform session. Only the two catalog APIs
// are routed to real handlers in an isolated fixture process, never to live storage.
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000',market='/commerce/skills',home='/commerce';
const catalog=JSON.parse(fs.readFileSync('src/features/commerce-studio/member-skill-catalog.json','utf8'));
const fixture=()=>fork('scripts/verify-commerce-skill-library.ts',[],{
  execArgv:['--require','./scripts/register-node-script-server-only.cjs','--import','tsx'],
  env:Object.fromEntries(['PATH','SystemRoot','TEMP','TMP','USERPROFILE','LOCALAPPDATA'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])),
});
export async function main(){
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN,user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user?.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  assert.equal(version.buildId,fs.readFileSync('.next/BUILD_ID','utf8').trim());
  const dir=path.resolve('.codex-evidence','skill-market-'+version.buildId);
  fs.mkdirSync(dir,{recursive:true});
  const report={build:version.buildId,version:version.sourceVersion,checked:[],styles:[],headings:[],fixtures:[],blocked:[],calls:[],errors:[],failed:[],consoleErrors:0,passed:false};
  const save=()=>fs.writeFileSync(path.join(dir,'browser.json'),JSON.stringify(report,null,2));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  async function run(mode){
    const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
    const server=fixture();
    const pending=new Map();
    let counter=0;
    try{
      const [started]=await once(server,'message',{signal:AbortSignal.timeout(15000)});
      assert.ok(started.ready);report.fixtures.push(started.fixture);
      server.on('message',reply=>{pending.get(reply.key)?.(reply);pending.delete(reply.key);});
      const call=payload=>new Promise((resolve,reject)=>{
        const key=++counter;
        const timer=setTimeout(()=>{pending.delete(key);reject(Error('Fixture timeout'));},12000);
        pending.set(key,result=>{clearTimeout(timer);resolve(result);});
        server.send({key,call:payload});
      });
      await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
      await ctx.addInitScript(({token,user,mode,base})=>{
        if(location.origin!==base)return;
        localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
        localStorage.setItem('user_theme_preference',mode==='dark'?'lattice':'soft-white');
        localStorage.setItem('user_theme_mode_preference',mode);
        localStorage.setItem('user_theme_preference_expires_at',new Date(Date.now()+3600000).toISOString());
      },{token,user,mode,base});
      let rejectLibrary=0,delayOpen=false;
      let observed,release;
      const seen=new Promise(resolve=>{observed=resolve;});
      const hold=new Promise(resolve=>{release=resolve;});
      await ctx.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==base)return route.abort();
        const api=url.pathname.match(/^\/api\/commerce\/studio\/(skills|connectors)$/)?.[1];
        if(api&&['GET','POST'].includes(req.method())){
          if(api==='skills'&&rejectLibrary&&req.method()==='GET'){
            rejectLibrary--;
            return route.fulfill({status:503,json:{error:'临时读取失败'}});
          }
          const body=req.method()==='POST'?req.postDataJSON():undefined;
          const {json,status}=await call({api,body});
          report.calls.push({mode,api,action:body?.action??(body?'save':'read'),status});
          if(delayOpen&&body?.action==='open'){observed();await hold;}
          return route.fulfill({status,json});
        }
        if(!['GET','HEAD'].includes(req.method())){report.blocked.push(url.pathname);return route.abort();}
        return route.continue();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(12500);
      p.on('pageerror',e=>report.errors.push({step:report.step,error:e.name}));
      p.on('console',m=>{if(m.type()==='error')report.consoleErrors++;});
      p.on('response',r=>{
        const url=new URL(r.url());
        if(url.origin===base&&r.status()>=400)report.failed.push({step:report.step,status:r.status(),path:url.pathname.replace(/[a-f0-9-]{16,}/g,'-')});
      });
      const button=name=>p.getByRole('button',{name,exact:true});
      const mark=step=>{report.step=mode+' '+step;save();};
      const done=()=>{report.checked.push(report.step);save();};
      const bar=p.locator('.cs-market-bar'),input=p.locator('.cs-market-search input'),dialog=p.locator('.cs-market-page dialog[open]');
      const homeScene=p.locator('.cs-home .cs-scene-grid button:enabled').first();
      const tab=key=>bar.locator('nav button').nth(['market','installed','connectors'].indexOf(key));
      async function ready(key){
        await p.waitForFunction(key=>location.pathname==='/commerce/skills'&&new URLSearchParams(location.search).get('view')===key,key);
        await p.waitForFunction(index=>document.querySelectorAll('.cs-market-bar nav button')[index]?.getAttribute('aria-pressed')==='true',['market','installed','connectors'].indexOf(key));
        assert.equal(await tab(key).getAttribute('aria-pressed'),'true');
        assert.equal(await p.locator('.cs-market-page').count(),1);
        assert.equal(await p.locator('.cs-market-side,.ca-chat-history,.cs-member-chat,.cs-scene-grid,.cs-scene-directory,.cs-market-more,.cs-history-item').count(),0);
        if(key==='connectors')await p.locator('.cs-connector-card').first().waitFor();
      }
      async function go(path){
        const res=await p.goto(base+path,{waitUntil:'domcontentloaded'});
        assert.equal(res.status(),200);
        await button('账户菜单').waitFor();
        await p.waitForFunction(()=>!!document.body.dataset.commerceAppearance);
        if(await p.evaluate(()=>document.body.dataset.commerceAppearance)!==mode){
          await button('账户菜单').click();
          await p.getByRole('switch',{name:'深色模式'}).click();
          await button('账户菜单').click();
        }
        await p.waitForFunction(mode=>document.body.dataset.commerceAppearance===mode,mode);
      }
      async function heading(target,file){
        await target.waitFor();
        const style=await target.evaluate(el=>{
          const style=getComputedStyle(el);
          let surface=el;
          while(surface.parentElement&&getComputedStyle(surface).backgroundColor==='rgba(0, 0, 0, 0)')surface=surface.parentElement;
          const bg=getComputedStyle(surface).backgroundColor,ink=style.color;
          function luminance(rgb){
            const [r,g,b]=rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
            return .2126*r+.7152*g+.0722*b;
          }
          const a=luminance(ink),b=luminance(bg);
          return {ink,bg,fontSize:style.fontSize,weight:style.fontWeight,line:style.lineHeight,
            contrast:Number(((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2))};
        });
        report.headings.push({mode,file,...style});save();
        assert.ok(style.contrast>=4.5,'Heading contrast '+file+' '+style.contrast);
      }
      async function inspect(target,file,snap=target){
        await target.waitFor();
        await p.evaluate(()=>document.fonts.ready);
        if(await target.locator('h1,h2').count())await heading(target.locator('h1,h2').first(),file);
        const style=await target.evaluate(el=>{
          const css=getComputedStyle(el),r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return {mode:document.body.dataset.commerceAppearance,ink:css.color,bg:css.backgroundColor,
            rect:[r.x,r.y,r.width,r.height].map(Math.round),outline:css.outlineStyle,
            inside:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,
            overflow:Math.max(el.scrollWidth-el.clientWidth,document.documentElement.scrollWidth-innerWidth),
            reachable:!!hit&&el.contains(hit)};
        });
        report.styles.push({file,...style});save();
        assert.equal(style.mode,mode);assert.ok(style.inside&&style.overflow<=2&&style.reachable,file);
        await snap.screenshot({path:path.join(dir,mode+'-'+file+'.png'),animations:'disabled'});
      }
      const escape=async()=>{await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});};
      const openAdd=async key=>{
        await button('添加素材、专家、技能或连接器').first().click();
        await p.locator('.cs-add-rows').getByRole('button',{name:key,exact:true}).first().hover();
        await p.getByRole('dialog',{name:'选择'+key,exact:true}).waitFor();
      };
      mark('home and more');
      await go(home);await homeScene.waitFor();
      assert.ok(await p.locator('.cs-scene-grid button').count()>1);
      await heading(p.locator('.cs-scenes>h2').first(),'home');
      await p.locator('.cs-scenes>h2').first().screenshot({path:path.join(dir,mode+'-home.png')});
      assert.equal(await p.locator('.cs-market-grid,.cs-scene-directory').count(),0);
      for(const name of ['AI图片','AI 视频'])assert.ok(await button(name).first().isVisible());
      const more=p.locator('.ca-rail-more-toggle'),menu=p.locator('.ca-rail-more-menu');
      await more.focus();await more.press('ArrowDown');
      await menu.waitFor();await p.waitForFunction(()=>document.activeElement?.getAttribute('role')==='menuitem');
      await p.keyboard.press('End');await p.keyboard.press('Escape');
      await p.waitForFunction(()=>document.activeElement?.classList.contains('ca-rail-more-toggle'));
      await more.click();
      assert.equal(await menu.getByText('创作技能',{exact:true}).count(),0);
      assert.equal(await menu.getByText('技能广场',{exact:true}).count(),1);
      await inspect(menu,'more');
      await menu.getByText('技能广场',{exact:true}).click();await ready('market');
      await button('安装 口播精剪').waitFor();
      done();
      mark('catalog and legacy links');
      for(const url of [market,market+'?view=directory',market+'?view=save']){
        await go(url);await ready('market');
        await p.locator('.cs-market-action:enabled').first().waitFor();
        assert.equal(await dialog.count(),0);
        assert.equal(await p.locator('.cs-market-card').count(),catalog.length);
      }
      await p.locator('.ca-rail').getByRole('button',{name:'Agent',exact:true}).first().hover();
      assert.equal(await p.locator('.cs-agent-flyout,.ca-chat-history').count(),0);
      await input.focus();await inspect(p.locator('.cs-market-main'),'catalog');
      await input.fill('不存在的任务xyz');await p.getByText('没有匹配的技能',{exact:false}).first().waitFor();
      await button('查看全部技能').click();assert.equal(await input.inputValue(),'');
      await p.locator('.cs-market-categories').getByText('图片',{exact:true}).click();
      assert.equal(await p.locator('.cs-market-card').count(),catalog.filter(i=>i.category==='图片').length);
      await p.locator('.cs-market-categories').getByText('全部',{exact:true}).click();
      await p.getByLabel('技能排序',{exact:true}).selectOption('usage');await input.fill(' 删除停顿 ');
      assert.equal(await p.locator('.cs-market-card').count(),1);
      done();
      mark('install, detail, focus and open');
      await button('安装 口播精剪').click();
      await button('使用 口播精剪').waitFor();
      const detail=button('查看 口播精剪 详情');
      await detail.click();await inspect(dialog,'detail');await escape();
      await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='查看 口播精剪 详情');
      await tab('installed').click();await ready('installed');
      await button('使用 口播精剪').waitFor();
      await p.reload({waitUntil:'domcontentloaded'});await ready('installed');
      await button('使用 口播精剪').click();
      await p.locator('.cs-agent-skill-selection').getByText('口播精剪',{exact:false}).first().waitFor();
      assert.equal(new URL(p.url()).searchParams.get('skill'),'speech-cut');
      await p.goBack();await ready('installed');await button('使用 口播精剪').waitFor();
      done();
      mark('composer aliases, connector links and history');
      await go(home);await homeScene.waitFor();await openAdd('技能');
      await p.locator('.cs-add-sub input').fill('删除停顿');
      await p.locator('.cs-add-skill').getByText('口播精剪').waitFor();
      await button('管理技能').click();await ready('market');
      await go(home);await homeScene.waitFor();await openAdd('连接器');
      await p.locator('.cs-add-sub input').fill('lark');
      await button('连接 飞书').click();await ready('connectors');
      await dialog.getByText('连接 飞书',{exact:true}).waitFor();
      assert.equal(await dialog.getByRole('button',{name:'连接',exact:true}).isDisabled(),true);
      await inspect(dialog,'service');await escape();
      await p.waitForFunction(()=>!new URLSearchParams(location.search).has('service'));
      await p.reload({waitUntil:'domcontentloaded'});await ready('connectors');
      assert.equal(await dialog.count(),0);
      await tab('installed').click();await ready('installed');
      await p.goBack();await ready('connectors');
      await p.goForward();await ready('installed');
      await tab('connectors').click();await ready('connectors');
      await input.fill('LARK');assert.equal(await p.locator('.cs-connector-card').count(),1);
      await button('查看 飞书 授权状态').click();await escape();
      await input.fill('钉钉');await button('查看 钉钉 详情').click();
      await dialog.getByText('连接 钉钉',{exact:true}).waitFor();await escape();
      await input.fill('');await inspect(p.locator('.cs-market-main'),'connectors');
      done();
      mark('custom address validation and readback');
      await button('自定义连接器').click();
      await dialog.getByText('暂无自定义连接器').waitFor();
      await dialog.getByRole('button',{name:'添加',exact:true}).click();
      await dialog.getByLabel('名称',{exact:true}).fill('保温杯素材');
      const url=dialog.getByLabel('MCP URL',{exact:true});
      await url.fill('http://catalog.invalid/mcp');
      await dialog.getByRole('button',{name:'保存',exact:true}).click();
      await dialog.getByRole('alert').waitFor();
      await url.fill('https://catalog.invalid/mcp');
      await dialog.getByRole('button',{name:'保存',exact:true}).click();
      await dialog.getByText('已保存地址 · 未连接',{exact:true}).waitFor();await escape();
      await button('自定义连接器').click();
      await dialog.getByLabel('搜索自定义连接器').fill('CATALOG');
      await dialog.getByText('保温杯素材',{exact:true}).waitFor();
      await inspect(dialog,'address');await escape();done();
      mark('custom skill creation and reuse');
      await tab('market').click();await ready('market');
      await button('创建技能').click();
      const editor=p.getByLabel('Agent创作要求',{exact:true}).first();
      await editor.waitFor();
      await p.waitForFunction(()=>document.querySelector('[aria-label="Agent创作要求"]')?.value.includes('帮我创建'));
      const name='保温杯开场',instruction='开场三秒先拍办公桌上的保温杯，再展示杯盖。';
      await editor.fill(instruction);
      await inspect(button('填写并保存技能'),'create-entry',p.locator('.ca-chat-composer').filter({has:button('填写并保存技能')}));
      await button('填写并保存技能').click();
      await dialog.getByLabel('技能名称').fill(name);
      assert.equal(await dialog.getByLabel('创作指令').inputValue(),instruction);
      await inspect(dialog,'create');await button('保存并安装').click();
      await dialog.getByText(name,{exact:true}).waitFor();
      await dialog.getByText('自建',{exact:true}).waitFor();
      await button('打开工具').click();await editor.waitFor();
      await p.waitForFunction(v=>document.querySelector('[aria-label="Agent创作要求"]')?.value.includes(v),instruction);
      assert.equal(decodeURIComponent(p.url()).includes(name),false);
      await p.goBack();await ready('market');
      await button('使用 '+name).waitFor();assert.equal(await dialog.count(),0);
      await tab('installed').click();await ready('installed');
      await button('查看 '+name+' 详情').click();await button('卸载').click();
      await dialog.getByRole('button',{name:'安装',exact:true}).waitFor();await escape();
      assert.equal(await button('使用 '+name).count(),0);
      await tab('market').click();await ready('market');await button('安装 '+name).waitFor();
      done();
      mark('read failure, retry and leaving during open');
      rejectLibrary=3;await go(market+'?view=market');
      await button('重新读取').first().click();
      await button('使用 口播精剪').waitFor();
      delayOpen=true;
      await button('使用 口播精剪').click();
      await Promise.race([seen,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('No open request')),8000);t.unref();})]);
      await button('带货创作首页').click();await homeScene.waitFor();release();
      await p.waitForTimeout(550);assert.equal(new URL(p.url()).pathname,home);
      assert.equal(await p.locator('.cs-member-chat').count(),0);
      done();
      mark('narrow desktop');
      await p.setViewportSize({width:1180,height:760});
      await go(market+'?view=installed');await ready('installed');
      await button('使用 口播精剪').waitFor();
      await inspect(p.locator('.cs-market-main'),'installed-1180');done();
    }finally{
      await ctx.close();server.kill();
    }
  }
  try{
    for(const mode of ['light','dark'])await run(mode);
    assert.deepEqual(report.errors,[]);
    for(const mode of ['light','dark']){
      const headings=report.headings.filter(h=>h.mode===mode).map(h=>h.file);
      for(const name of ['home','catalog','detail','create','service','address','connectors','installed-1180'])assert.ok(headings.includes(name),name);
    }
    assert.equal(report.blocked.filter(p=>/quotes|checkout|jobs|pay|generate/.test(p)).length,0);
    assert.ok(report.failed.every(f=>(f.status===400&&f.path.endsWith('/studio/connectors'))||(f.status===503&&f.path.endsWith('/studio/skills'))));
    for(const name of ['catalog','more','create','address','detail','service','connectors']){
      const samples=report.styles.filter(v=>v.file===name);
      assert.equal(samples.length,2);
      assert.notEqual(samples[0].bg,samples[1].bg,'Theme surface unchanged: '+name);
    }
    report.passed=true;
    console.log(JSON.stringify({build:report.build,checks:report.checked.length,styles:report.styles.length,requests:report.calls.length,failedAsExpected:report.failed.length,passed:true}));
  }finally{save();await browser.close();}
}
