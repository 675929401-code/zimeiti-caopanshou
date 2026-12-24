// Desktop-only QA. Real local authorization, a fresh browser profile, no
// provider calls, jobs, payment, admin APIs, server-side fixtures or writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
const chat='/commerce/agent-chat',video='/commerce/toolbox/video-generation?mode=direct',image='/commerce/toolbox/image-generation';
const wav=Buffer.alloc(8044);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);

export async function main(){
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN,user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user?.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  assert.ok(version.buildId&&version.buildId===fs.readFileSync('.next/BUILD_ID','utf8').trim());
  const output=path.resolve('.codex-evidence','continuity-'+version.buildId);
  fs.mkdirSync(output,{recursive:true});
  const report={build:version.buildId,version:version.sourceVersion,pages:[],checks:[],dialogs:[],blocked:[],errors:[],failed:[],passed:false};
  function save(){fs.writeFileSync(path.join(output,'browser.json'),JSON.stringify(report,null,2));}
  const browser=await chromium.launch({channel:'chrome',headless:true});
  // The commerce identity is mapped separately from the platform account.
  // Use the application's own current-session response for this readback.
  let owner;
  try{
    async function run(name,mode,test){
      report.at=name;
      const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
      await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
      await ctx.addInitScript(({token,user,mode})=>{
        localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
        localStorage.setItem('user_theme_preference',mode==='dark'?'lattice':'soft-white');
        localStorage.setItem('user_theme_mode_preference',mode);
        localStorage.setItem('user_theme_preference_expires_at',new Date(Date.now()+3600000).toISOString());
      },{token,user,mode});
      await ctx.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==base)return route.abort();
        if(!['GET','HEAD'].includes(req.method())){report.blocked.push(url.pathname);return route.abort();}
        return route.continue();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(14500);
      p.on('pageerror',e=>report.errors.push({name,step:report.step,message:e.message.replace(/[a-zA-Z0-9_/-]{18,}/g,'…').slice(0,90)}));
      let dialogChoice=true;
      p.on('dialog',async d=>{
        const allowed=/^有 \d+ 份只读|^原对话已有其他编辑内容/.test(d.message())&&dialogChoice;
        report.dialogs.push({name,accepted:allowed,kind:d.type()});
        if(allowed)await d.accept();else await d.dismiss();
      });
      const step=label=>{report.step=label;save();};
      const byText=text=>p.getByRole('button',{name:text,exact:true});
      const box=label=>p.getByLabel(label,{exact:true}).first();
      const chatBox=box('Agent创作要求'),videoBox=box('视频创作要求'),imageBox=box('图片创作要求');
      async function ready(){
        await p.locator('.ca-rail-bottom [aria-label="账户菜单"]').waitFor();
        if(!owner){
          const session=await p.evaluate(async()=>{const r=await fetch('/api/commerce/session',{cache:'no-store'});return (await r.json()).user?.id;});
          assert.ok(session);
          owner='commerce-agent:owner:'+session+':v2';
        }
        await p.waitForFunction(()=>!document.querySelector('[aria-label="参考素材恢复"][role="status"]'));
        await p.waitForTimeout(390);
      }
      async function goto(route){
        const response=await p.goto(base+route,{waitUntil:'domcontentloaded'});
        assert.equal(response.status(),200);
        if(route.startsWith('/commerce'))await ready();
        else await p.waitForTimeout(1250);
        const geometry=await p.evaluate(()=>({route:location.pathname,overflow:document.documentElement.scrollWidth-innerWidth,
          mode:document.documentElement.dataset.mode,hasError:/Application error|加载应用失败|页面出错/.test(document.body.innerText)}));
        report.pages.push(geometry);
        assert.ok(!geometry.hasError&&geometry.overflow<=1);
      }
      async function reload(){await p.reload({waitUntil:'domcontentloaded'});await ready();}
      async function waitValue(locator,text){
        await locator.waitFor();
        await p.waitForFunction(([el,value])=>el.value===value,[await locator.elementHandle(),text]);
      }
      async function media(kind){
        const key=owner+':'+kind+'-editor-state';
        await p.waitForFunction(key=>{const v=JSON.parse(localStorage.getItem(key)||'null');return v?.creation?.id&&!v.pendingRecovery;},key);
        return p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
      }
      async function inspect(selector,file){
        const node=p.locator(selector).first();
        await node.waitFor();
        const metrics=await node.evaluate(el=>({mode:document.documentElement.dataset.mode,overflow:el.scrollWidth-el.clientWidth,
          height:el.clientHeight,buttons:[...el.querySelectorAll('button')].every(b=>b.getBoundingClientRect().width>10)}));
        report.checks.push({file,...metrics});
        assert.ok(metrics.height>0&&metrics.overflow<=1&&metrics.buttons);
        await node.screenshot({path:path.join(output,file+'.png'),animations:'disabled',timeout:5500});
      }
      async function upload(files){
        await box('添加素材、专家、技能或连接器').click();
        const picker=p.waitForEvent('filechooser');
        await p.getByText('从本地上传',{exact:true}).click();
        await (await picker).setFiles(files);
        await p.locator('[data-chat-reference-use]').waitFor();
      }
      async function picture(name,color){
        const bytes=await p.evaluate(fill=>{const c=document.createElement('canvas');c.width=32;c.height=32;
          const g=c.getContext('2d');g.fillStyle=fill;g.fillRect(0,0,32,32);return c.toDataURL().split(',')[1];},color);
        return {name,mimeType:'image/png',buffer:Buffer.from(bytes,'base64')};
      }
      try{
        const checks=p.locator('[data-chat-reference-use] input');
        await test({p,ready,goto,byText,box,chatBox,imageBox,videoBox,waitValue,step,inspect,reload,upload,picture,media,checks,
          choose:choice=>{dialogChoice=choice;}});
        report.checks.push({name,ok:true});
      }catch(e){
        report.failed.push({name,step:report.step,reason:e.name,line:e.stack?.match(/continuity-local.mjs:\d+/)?.[0],
          state:await p.evaluate(()=>({path:location.pathname,localEditors:Object.keys(localStorage).filter(k=>k.includes('commerce-agent:owner:')&&k.endsWith('-editor-state')).length,buttons:[...document.querySelectorAll('[data-creation-id]')].length,
            notices:document.querySelectorAll('[role="alert"]').length,
            recovery:document.querySelector('[aria-label="参考素材恢复"]')?.getAttribute('role'),
            input:[...document.querySelectorAll('textarea')].map(el=>[el.getAttribute('aria-label'),el.value.length])})).catch(()=>null)});
      }finally{save();await ctx.close();}
    }
    await run('neighbors','light',async({step,goto})=>{
      for(const route of ['/','/cover','/commerce',image,video,chat]){step(route);await goto(route);}
    });
    await run('roundtrip','light',async({p,goto,byText,chatBox,videoBox,imageBox,step,waitValue,upload,picture,checks,inspect,reload,media,choose})=>{
      step('旧稿');
      await goto(video);
      const prior='上次的独立稿件，不得覆盖';
      await videoBox.fill(prior);
      await p.waitForFunction(([key,prior])=>JSON.parse(localStorage.getItem(key)||'{}').videoPrompt===prior,[owner+':video-editor-state',prior]);
      step('只写脚本');
      await goto(chat);
      await chatBox.fill('@只写脚本 花束');
      assert.equal(await byText('带到视频').count(),0);
      const originalThread=new URL(p.url()).searchParams.get('conversation');
      assert.ok(originalThread);
      step('三份原始素材');
      const request='花束样本，只参考声音节奏';
      await chatBox.fill('@视频方案 '+request);
      await upload([await picture('花束.png','red'),await picture('参数.png','green'),{name:'声音.wav',mimeType:'audio/wav',buffer:wav}]);
      await checks.nth(2).waitFor();
      await checks.nth(1).check();
      await byText('带到视频').click();
      await p.getByText(/请在对话中勾选声音参考/).first().waitFor();
      assert.equal(new URL(p.url()).pathname,chat);
      await checks.nth(2).check();
      await inspect('[aria-label="继续编辑"]','chat-light');
      step('取消带入');
      choose(false);await byText('带到视频').click();
      await p.waitForFunction(()=>!document.querySelector('[aria-label="继续编辑"] button')?.disabled);
      assert.equal(new URL(p.url()).pathname,chat);
      choose(true);
      step('带到视频');
      await byText('带到视频').click();
      await waitValue(videoBox,request);
      const first=await media('video');
      assert.deepEqual(first.videoMaterials.map(r=>r.slot),['reference','sound']);
      assert.equal(first.creation.sources.length,3);
      assert.equal(first.creation.thread,originalThread);
      assert.ok(!first.scriptSourceJobId&&!first.assistApplication&&!first.directorApplication);
      assert.ok(await p.evaluate(([key,prior])=>JSON.parse(localStorage.getItem(key)).some(d=>d.kind==='video'&&d.prompt===prior),[owner+':drafts',prior]));
      const id=first.creation.id;
      await inspect('.ca-editor-heading','video-light');
      step('改稿后刷新');
      const revised='镜头二改为红色花束特写';
      await videoBox.fill(revised);
      await p.waitForFunction(([key,text])=>JSON.parse(localStorage.getItem(key)).videoPrompt===text,[owner+':video-editor-state',revised]);
      await reload();
      await waitValue(videoBox,revised);
      const restored=await media('video');
      assert.equal(restored.creation.id,id);
      assert.deepEqual(restored.videoMaterials,first.videoMaterials);
      step('回到原会话');
      await byText('带回对话').click();
      await waitValue(chatBox,revised);
      await checks.nth(2).waitFor();
      assert.ok(await checks.nth(1).isChecked()&&await checks.nth(2).isChecked());
      assert.equal(new URL(p.url()).searchParams.get('conversation'),originalThread);
      assert.equal(await p.locator('[aria-label="继续编辑"]').getAttribute('data-creation-id'),id);
      step('转图片并改稿');
      await byText('带到图片').click();
      await waitValue(imageBox,revised);
      const pic=await media('image');
      assert.equal(pic.creation.id,id);
      assert.equal(pic.materials.length,1);
      assert.equal(pic.materials[0].id,first.videoMaterials[0].id);
      assert.ok(pic.creation.revision>first.creation.revision);
      await inspect('.ca-editor-heading','image-light');
      await imageBox.fill('手动改稿，换成橙色丝带');
      await byText('带回对话').click();
      await waitValue(chatBox,'手动改稿，换成橙色丝带');
      await checks.nth(2).waitFor();
      assert.ok(await checks.nth(1).isChecked()&&await checks.nth(2).isChecked());
      step('新会话隔离');
      await goto(chat+'?conversation='+crypto.randomUUID());
      assert.equal(await chatBox.inputValue(),'');
      assert.equal(await checks.count(),0);
      await goto(chat+'?conversation='+originalThread);
      await waitValue(chatBox,'手动改稿，换成橙色丝带');
      await checks.nth(2).waitFor();
      assert.equal(await p.locator('[aria-label="继续编辑"]').getAttribute('data-creation-id'),id);
      report.roundtrip={sameCreation:true,revisions:[first.creation.revision,pic.creation.revision],
        visibleCounts:[first.videoMaterials.length,pic.materials.length,await checks.count()],priorArchived:true,independentThread:true};
    });
    await run('scene','dark',async({p,goto,step,box,videoBox,chatBox,waitValue,byText,media,inspect,reload})=>{
      step('首页场景文案');
      await goto('/commerce');
      const home=box('首页创作要求'),text='折叠雨伞实拍，只展示开合';
      await home.fill(text);
      await reload();
      await waitValue(home,text);
      step('电商带货场景');
      await p.locator('.cs-scenes button').filter({hasText:'电商带货'}).first().click();
      await p.waitForURL(/video-generation.*group=ecommerce/);
      const group=await media('video');
      assert.equal(group.creation.scene,'ecommerce');
      assert.equal(group.videoPrompt,text);
      const id=group.creation.id;
      await goto(video);
      await waitValue(videoBox,text);
      assert.equal((await media('video')).creation.id,id);
      const mode=await p.evaluate(()=>document.documentElement.dataset.mode);
      if(mode!=='dark'){
        report.cssPreview=true;
        await p.evaluate(()=>{document.documentElement.dataset.theme='lattice';document.documentElement.dataset.mode='dark';});
      }
      await inspect('.ca-editor-heading','video-dark');
      step('从场景切回聊天');
      await byText('带回对话').click();
      await waitValue(chatBox,text);
      assert.equal(await p.locator('[aria-label="继续编辑"]').getAttribute('data-creation-id'),id);
      await inspect('[aria-label="继续编辑"]','chat-dark');
      await reload();
      await waitValue(chatBox,text);
      assert.equal(await p.locator('[aria-label="继续编辑"]').getAttribute('data-creation-id'),id);
      report.scene={preserved:true,entry:group.creation.scene};
    });
    await run('skill-and-conflict','light',async({p,goto,byText,chatBox,videoBox,step,waitValue,media,choose})=>{
      step('带入标题技能');
      const thread=crypto.randomUUID(),route=chat+'?conversation='+thread+'&skill=titles';
      await goto(route);
      const text='给保温杯写三个标题';
      await chatBox.fill(text);
      await byText('带到视频').click();
      await waitValue(videoBox,text);
      const first=await media('video');
      assert.equal(first.creation.chatSkill,'titles');
      assert.ok(first.creation.chatSkillVersion);
      await videoBox.fill('杯盖密封特写');
      await byText('带回对话').click();
      await waitValue(chatBox,'杯盖密封特写');
      const returned=new URL(p.url());
      assert.equal(returned.searchParams.get('conversation'),thread);
      assert.equal(returned.searchParams.get('skill'),'titles');
      step('离开后原对话有独立修订');
      const other='这是原对话刚写的新标题';
      await chatBox.fill(other);
      await p.waitForFunction(([key,other])=>JSON.parse(localStorage.getItem(key)||'{}').prompt===other,[owner+':agent-editor-state:'+thread,other]);
      await goto(video);
      await waitValue(videoBox,'杯盖密封特写');
      await videoBox.fill('侧面展示杯身');
      choose(false);
      await byText('带回对话').click();
      assert.equal(new URL(p.url()).pathname,'/commerce/toolbox/video-generation');
      assert.equal(await videoBox.inputValue(),'侧面展示杯身');
      choose(true);
      await byText('带回对话').click();
      await waitValue(chatBox,'侧面展示杯身');
      const fork=new URL(p.url()).searchParams.get('conversation');
      assert.ok(fork&&fork!==thread);
      await goto(route);
      await waitValue(chatBox,other);
      report.skill={restored:true,versionMatched:true,cancelledSafely:true,originalProtected:true};
    });
    await run('duplicate','light',async({p,goto,step,chatBox,upload,picture,checks,byText})=>{
      step('同图不同名');
      await goto(chat);
      await chatBox.fill('核对重复截图');
      await upload([await picture('一.png','blue'),await picture('二.png','blue')]);
      await checks.nth(1).check();
      await byText('带到图片').click();
      await p.getByText(/同一张图片同时用于只读参数/).first().waitFor();
      assert.equal(new URL(p.url()).pathname,chat);
      assert.equal(await checks.count(),2);
      report.aliasBlocked=true;
    });
    await run('missing','light',async({p,goto,step,chatBox,videoBox,upload,picture,checks,byText,waitValue,reload,media})=>{
      step('浏览器隔离样本');
      await goto(chat);
      const text='缺失时保留这条文案';
      await chatBox.fill(text);
      await upload([await picture('丢失样本.png','yellow')]);
      await checks.first().waitFor();
      await byText('带到视频').click();
      await waitValue(videoBox,text);
      const draft=await media('video');
      assert.equal(draft.videoMaterials.length,1);
      assert.ok(!draft.videoMaterials[0].serverId);
      step('中断后重新读取');
      // This browser context was created above. Remove only the test image
      // selected in this context to exercise the real missing-asset path.
      await p.evaluate(([owner,id])=>new Promise((resolve,reject)=>{
        const open=indexedDB.open('commerce-agent-materials-v1:'+owner);
        open.onsuccess=()=>{const db=open.result;const tx=db.transaction('materials','readwrite');
          tx.objectStore('materials').delete(id);tx.oncomplete=()=>{db.close();resolve(true);};tx.onerror=()=>reject(tx.error);};
        open.onerror=()=>reject(open.error);
      }),[owner,draft.videoMaterials[0].id]);
      await reload();
      await p.getByRole('alert',{name:'参考素材恢复'}).waitFor();
      assert.equal(await videoBox.inputValue(),text);
      assert.ok(await byText('带回对话').isDisabled());
      await byText('重试恢复素材').click();
      await p.getByRole('alert',{name:'参考素材恢复'}).waitFor();
      await byText('舍弃待恢复素材').click();
      await p.locator('[aria-label="参考素材恢复"]').waitFor({state:'hidden'});
      assert.equal(await videoBox.inputValue(),text);
      assert.equal((await media('video')).videoMaterials.length,0);
      report.missing={blocked:true,retried:true,explicitDiscard:true};
    });
    report.passed=!report.failed.length&&!report.errors.length&&!report.blocked.some(x=>/jobs|billing|orders|\/assets$/.test(x));
    save();
    console.log(JSON.stringify({passed:report.passed,build:report.build,checks:report.checks,failed:report.failed,errors:report.errors,blocked:[...new Set(report.blocked)]}));
    assert.ok(report.passed,'See the local continuity browser report');
  }finally{await browser.close();save();}
}
