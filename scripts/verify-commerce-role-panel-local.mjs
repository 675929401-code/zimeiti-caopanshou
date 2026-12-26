// Desktop QA with the project's local session wrappers. Only reads business
// data. An administrator must complete the real application password check.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
const api='/api/admin/commerce';
const auth='/api/admin/access-control/unlock';
const hash=s=>createHash('sha256').update(s).digest('hex');
const state=e=>e.draftOnly?'卡片草稿':e.adminOnly?'仅后台':e.alternate?'备用入口':'当前入口';

export async function main(){
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const admin=!!process.env.LOCAL_NAV_ADMIN_TOKEN;
  const token=admin?process.env.LOCAL_NAV_ADMIN_TOKEN:process.env.R267_CUSTOMER_TOKEN;
  const user=admin?JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user:JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER);
  assert.ok(token&&user?.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  assert.ok(version.buildId&&version.buildId===fs.readFileSync('.next/BUILD_ID','utf8').trim());
  const output=path.resolve('.codex-evidence','roles-'+version.buildId);
  fs.mkdirSync(output,{recursive:true});
  const report={build:version.buildId,version:version.sourceVersion,admin,errors:[],consoleErrors:[],deniedWrites:[],pages:[],passed:false};
  const save=()=>fs.writeFileSync(path.join(output,admin?'admin.json':'member.json'),JSON.stringify(report,null,2));
  const headers={Authorization:'Bearer '+token};
  let step='',browser;
  try{
    if(!admin){
      const denied=await fetch(base+api,{headers,redirect:'error'});
      report.denied=denied.status;
      assert.equal(denied.status,403);
    }else{
      // The registered credential is forwarded only via an anonymous pipe.
      assert.ok(!process.stdin.isTTY);
      const input=fs.readFileSync(0,'utf8').replace(/^\uFEFF/,'').trim();
      let password;
      try{password=JSON.parse(input).password;}catch{throw Error('LOCAL_QA_INPUT_REQUIRED');}
      assert.ok(typeof password==='string'&&password.length);
      const result=await fetch(base+auth,{method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({password,mode:'login',durationMinutes:15}),redirect:'error',signal:AbortSignal.timeout(15000)});
      password=null;
      step=/zimeiti_admin_step_up=([^;]+)/.exec(result.headers.get('set-cookie')||'')?.[1]||'';
      const data=await result.json();
      assert.ok(result.ok&&step&&data.success&&data.authMethod==='login_password','STEP_UP_NOT_VERIFIED_'+result.status);
      report.realUnlock=true;
    }
    browser=await chromium.launch({channel:'chrome',headless:true});
    const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce'});
    await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'},
      ...(admin?[{name:'zimeiti_admin_step_up',value:step,url:base,httpOnly:true,sameSite:'Strict'}]:[])]);
    await ctx.addInitScript(({token,user})=>{
      localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
    },{token,user});
    await ctx.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==base)return route.abort();
      if(!['GET','HEAD'].includes(req.method())){report.deniedWrites.push(url.pathname);return route.abort();}
      return route.continue();
    });
    const p=await ctx.newPage();
    p.setDefaultTimeout(18000);
    p.on('pageerror',err=>report.errors.push({route:report.at,error:err.name,
      message:err.message.replace(/(?:https?:\/\/|[a-z0-9_/-]{18,})\S*/gi,'…').slice(0,116),
      chunk:err.stack?.match(/static\/chunks\/[\w.-]+:\d+:\d+/)?.[0]}));
    p.on('console',msg=>{if(msg.type()==='error')report.consoleErrors.push(msg.text().slice(0,78).replace(/(?:https?:\/\/|[a-z0-9_/-]{21,})\S*/gi,'…').replace(/[^a-zA-Z 0-9一-龟]/gu,''));});
    const panel=p.getByTestId('commerce-roles');
    for(const route of ['/', '/cover','/commerce','/commerce/toolbox/video-generation?mode=direct','/commerce/toolbox/image-generation','/commerce/agent-chat']){
      report.at=route;
      const response=await p.goto(base+route,{waitUntil:'domcontentloaded'});
      assert.equal(response.status(),200);
      await p.waitForFunction(()=>document.body.innerText.trim().length>24);
      if(admin&&route.startsWith('/commerce'))await p.locator('.ca-rail-bottom [aria-label="账户菜单"]').waitFor();
      await p.waitForLoadState('load');
      await p.waitForTimeout(route==='/'?1800:680);
      const geometry=await p.evaluate(()=>({route:location.pathname,width:innerWidth,height:innerHeight,
        overflow:document.documentElement.scrollWidth-innerWidth,hasError:/Application error|加载应用失败|页面出错/.test(document.body.innerText)}));
      assert.ok(!geometry.hasError&&!await panel.count());
      report.pages.push(geometry);
      if(route==='/commerce/agent-chat'&&!admin){
        const session=await ctx.request.get(base+'/api/commerce/session',{headers:{...headers,Origin:base},maxRedirects:0});
        report.commerceStatus=session.status();
        if(session.status()===403){
          await p.waitForFunction(()=>/联系管理员|尚未开通|暂未开通/.test(document.body.innerText));
          assert.equal(await p.getByLabel('Agent创作要求').count(),0);
          report.commerceGate=true;
        }
      }
      if(route==='/commerce/agent-chat'&&(admin||report.commerceStatus===200)){
        report.at='composer';
        const composer=p.getByLabel('Agent创作要求');
        await composer.first().waitFor();
        assert.equal(await composer.count(),1);
        await composer.fill('@');
        await p.getByRole('button',{name:'@只写脚本',exact:true}).click();
        assert.equal(await composer.inputValue(),'@只写脚本 ');
        await p.getByText('本轮只写脚本，不创建图片或视频制作单。').waitFor();
        await composer.fill('@');
        await p.getByRole('button',{name:'@视频方案',exact:true}).click();
        await p.getByText('先出视频方案，核对素材和报价后再制作。').waitFor();
        report.outputChoices=true;
        save();
        await composer.fill('');
        await p.getByLabel('添加素材、专家、技能或连接器').click();
        const chooser=p.waitForEvent('filechooser');
        await p.getByText('从本地上传',{exact:true}).click();
        const wav=Buffer.alloc(8044);
        wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
        wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
        wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
        wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
        report.at='audio';
        await (await chooser).setFiles({name:'测试声音.wav',mimeType:'audio/wav',buffer:wav});
        const notice=p.locator('[data-chat-reference-use]');
        await notice.waitFor();
        const box=notice.getByRole('checkbox');
        assert.equal(await box.isChecked(),false);
        await composer.fill('只参考这段声音的节奏，先给方案');
        await box.check();
        assert.ok(await box.isChecked());
        assert.ok((await notice.innerText()).includes('不会听写'));
        assert.equal(await notice.evaluate(el=>el.scrollWidth-el.clientWidth),0);
        await box.uncheck();
        assert.equal(await box.isChecked(),false);
        await p.getByTitle('移除 测试声音.wav',{exact:true}).click();
        assert.equal(await notice.count(),0);
        assert.ok((await composer.inputValue()).includes('先给方案'));
        await composer.fill('');
        report.audioOptIn=true;
        save();
        await p.getByLabel('添加素材、专家、技能或连接器').click();
        const imageChooser=p.waitForEvent('filechooser');
        await p.getByText('从本地上传',{exact:true}).click();
        const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
        report.at='screenshot';
        await (await imageChooser).setFiles({name:'参数样本.png',mimeType:'image/png',buffer:png});
        await notice.waitFor();
        assert.ok((await notice.innerText()).includes('只读参数'));
        assert.equal(await box.isChecked(),false);
        await box.check();
        assert.ok(await box.isChecked());
        await p.getByTitle('移除 参数样本.png',{exact:true}).click();
        assert.equal(await notice.count(),0);
        report.factsOptIn=true;
      }
      save();
    }
    if(admin){
      report.at='roles';
      const response=p.waitForResponse(r=>new URL(r.url()).pathname===api&&r.request().method()==='GET');
      await p.goto(base+'/admin?tab=workspace-models&project=commerce',{waitUntil:'domcontentloaded'});
      const res=await response;
      assert.ok(res.ok(),'OVERVIEW_'+res.status());
      const data=await res.json();
      await panel.waitFor();
      const rows=data.roleEntries;
      report.live=data.current?.releaseVersion;
      report.entries=rows.length;
      assert.equal(new Set(rows.map(e=>e.key)).size,rows.length);
      const liveIds=new Set(data.current?.manifest?.promptVersionIds||[]);
      const roleRows=data.prompts.filter(r=>r.prompt_key.startsWith('role.'));
      report.liveRoles=roleRows.filter(r=>liveIds.has(r.id)).length;
      report.roles=roleRows.map(r=>({version:r.version,status:r.status,current:liveIds.has(r.id),targets:JSON.parse(r.content).targets}));
      const search=panel.getByLabel('搜索入口或角色');
      const select=panel.getByLabel('筛选入口状态');
      const overview=panel.locator('dl').first();
      const fields=overview.locator('[data-role-field]');
      const byName=name=>panel.getByRole('button',{name,exact:true});
      report.states={};report.fieldChecks=0;report.formChecks=0;report.reviewed=[];report.openedDrafts=[];
      for(const group of new Set(rows.map(state))){
        const expected=rows.filter(e=>state(e)===group).length;
        await select.selectOption(group);
        assert.equal(await panel.locator('aside button[aria-pressed]').count()-2,expected);
        report.states[group]=expected;
      }
      await select.selectOption('');
      const summary=[];
      for(const row of rows){
        report.at=row.key;
        await search.fill(row.key);
        const item=panel.locator('aside button[aria-pressed]').filter({hasText:row.name}).first();
        await item.click();
        assert.equal(await panel.locator('code').first().textContent(),row.key);
        const shown=await fields.evaluateAll(els=>Object.fromEntries(els.map(el=>[el.dataset.roleField,el.textContent])));
        assert.deepEqual(shown,{...row.guidance,method:row.baseline});
        assert.equal(Object.keys(shown).length,5);
        report.fieldChecks+=5;
        summary.push({key:row.key,name:row.name,group:row.group,state:state(row),digest:hash(JSON.stringify(shown))});
        if(['scene.art-motion','scene.turn-proof','director.store-fitting-pair'].includes(row.key)){
          const entry=panel.locator('details').filter({hasText:'对照草稿'}).first();
          if(await entry.count()){
            await entry.locator('summary').click();
            const actual=await entry.locator('dd').allTextContents();
            assert.equal(actual.length,5);
            assert.ok(roleRows.some(r=>!liveIds.has(r.id)&&r.status==='draft'&&JSON.parse(r.content).targets.includes(row.key)&&['mission','method','evidence','adaptation','review'].every((k,i)=>JSON.parse(r.content)[k]===actual[i])));
            report.openedDrafts.push(row.key);
          }
        }
        if(row.key==='scene.art-motion'){
          await overview.scrollIntoViewIfNeeded();
          const css=await overview.locator('dd').first().evaluate(el=>{const c=getComputedStyle(el);return {font:c.fontSize,line:c.lineHeight,color:c.color,overflow:el.scrollWidth-el.clientWidth};});
          assert.ok(css.overflow<=1);
          report.css=css;
          await overview.screenshot({path:path.join(output,'内置与草稿.png')});
        }
        if(await byName('按此入口创建角色').count()&&(!report.reviewed.includes(row.group)||row.alternate&& !report.reviewed.includes('备用'))){
          await byName('按此入口创建角色').click();
          const values=await panel.locator('textarea').evaluateAll(els=>els.map(el=>el.value));
          assert.deepEqual(values,['mission','method','evidence','adaptation','review'].map(k=>shown[k]));
          report.formChecks+=values.length;
          report.reviewed.push(row.group);if(row.alternate)report.reviewed.push('备用');
          const method=panel.locator('textarea').nth(1);
          await method.fill('未保存的输入');
          p.once('dialog',d=>d.dismiss());
          await byName('返回列表').click();
          assert.equal(await method.inputValue(),'未保存的输入');
          p.once('dialog',d=>d.accept());
          await byName('返回列表').click();
        }
      }
      fs.writeFileSync(path.join(output,'逐卡.json'),JSON.stringify(summary,null,2));
      await search.fill('不存在的入口999999');await panel.getByText('没有找到匹配项。').waitFor();
      await search.fill('');
      const focusState=el=>({active:el===document.activeElement,visible:el.matches(':focus-visible'),
        outline:getComputedStyle(el).outlineStyle,shadow:getComputedStyle(el).boxShadow!=='none',
        frame:el.parentElement.matches(':focus-within')&&(getComputedStyle(el.parentElement).outlineStyle!=='none'||getComputedStyle(el.parentElement).boxShadow!=='none'),
        target:document.activeElement?.tagName});
      const hasRing=x=>x.active&&x.visible&&(x.outline!=='none'||x.shadow||x.frame);
      await p.mouse.move(1,1);
      await search.focus();await p.keyboard.press('Tab');
      const category=panel.getByLabel('筛选分类');
      await p.waitForTimeout(220);
      report.categoryFocus=await category.evaluate(focusState);
      await p.keyboard.press('Tab');
      await p.waitForTimeout(220);
      report.stateFocus=await select.evaluate(focusState);
      await panel.locator('aside').getByLabel('筛选入口状态').locator('..').screenshot({path:path.join(output,'入口状态键盘焦点.png')});
      report.keyboard=hasRing(report.categoryFocus)&&hasRing(report.stateFocus);
      save();
      report.overflow=await panel.evaluate(el=>el.scrollWidth-el.clientWidth);
      assert.ok(report.overflow<=1&&report.formChecks>0&&report.openedDrafts.length>=2);
      for(const name of ['卡片中心','模型路由','角色与绑定']){
        await p.getByLabel('带货管理分区').getByRole('button',{name,exact:true}).click();
        await p.waitForTimeout(250);
        report.pages.push({adminSection:name});
      }
      await panel.waitFor();
      assert.equal((await p.request.get(base+api)).status(),200);
      assert.ok(report.keyboard);
    }
    report.primaryErrors=report.errors.filter(e=>!['/','/cover'].includes(e.route));
    report.adjacentErrors=report.errors.filter(e=>['/','/cover'].includes(e.route));
    report.adjacentPassed=report.adjacentErrors.length===0;
    assert.equal(report.primaryErrors.length,0);
    report.passed=true;
  }finally{
    try{await browser?.close();}finally{
      if(step){
        const lock=await fetch(base+auth,{method:'DELETE',headers:{...headers,'x-admin-step-up':step},redirect:'error'});
        report.relocked=lock.ok&&(await lock.json()).success===true;
        const rejected=await fetch(base+api,{headers:{...headers,'x-admin-step-up':step},redirect:'error'});
        report.afterLock=rejected.status;
        if(!report.relocked||rejected.ok)report.passed=false;
        step='';
      }
      save();console.log(JSON.stringify({admin,passed:report.passed,at:report.at,entries:report.entries,checked:report.fieldChecks,locked:report.relocked}));
    }
  }
  assert.ok(report.passed);
}
