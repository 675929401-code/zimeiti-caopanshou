// Read the running site's menus in a fresh local browser. No provider or write request.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
export async function main(){
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN,user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user?.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  assert.ok(version.buildId&&version.buildId===fs.readFileSync('.next/BUILD_ID','utf8').trim());
  const output=path.resolve('.codex-evidence','composer-'+version.buildId+(process.env.COMPOSER_QA==='style'?'-preview':process.env.COMPOSER_QA==='observe'?'-observe':''));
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
      await ctx.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==base)return route.abort();
        if(req.method()==='POST'&&url.pathname==='/api/commerce/director-conversations'&&req.postDataJSON().action==='open')return route.continue();
        if(!['GET','HEAD'].includes(req.method())){report.blocked.push(url.pathname+(url.searchParams.get('estimate')==='1'?'?estimate=1':''));return route.abort();}
        return route.continue();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(14500);
      p.on('pageerror',e=>report.errors.push(e.name));
      const baseline=process.env.COMPOSER_QA==='before';
      const draft='### 3–7s\n- 景别 / 角度　中景，跟拍\n- 动作　拿起外套，慢慢翻到背面。\n- 台词　先看肩部的走线。\n';
      for(const [name,url,label] of [
        ['director','video-generation?scene=spoken-product&mode=director','编导聊天输入'],
        ['video','video-generation?mode=direct','视频创作要求'],['image','image-generation','图片创作要求']
      ]){
        await p.goto(base+'/commerce/toolbox/'+url,{waitUntil:'domcontentloaded'});
      await p.locator('body[data-commerce-appearance]').waitFor();
      if(await p.locator('body').getAttribute('data-commerce-appearance')!==mode){
        const account=p.locator('.ca-rail [aria-label="账户菜单"]').first();
        await account.click();
        await p.getByRole('switch',{name:'深色模式'}).click();
        await account.click();
      }
      await p.locator('body[data-commerce-appearance="'+mode+'"]').waitFor();
        const gate=name==='director';
        const input=p.getByLabel(label,{exact:true});
        await input.waitFor();
        if(name!=='image'&&!baseline){
          const stage=p.locator('.ca-preview .vs-view');
          await stage.waitFor();
          const reel=stage.locator('video.vs-standby');
          await reel.waitFor();
          await p.waitForFunction(()=>document.querySelector('video.vs-standby')?.readyState>=2);
          assert.ok(await reel.evaluate(el=>el.muted&&el.loop&&!el.controls&&el.playsInline&&getComputedStyle(el).maskImage!=='none'));
          if(!await p.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)){
            await p.waitForFunction(()=>document.querySelector('video.vs-standby')?.currentTime>0);
          }
          await stage.screenshot({path:path.join(output,mode+'-'+name+'-standby.png')});
        }
        if(process.env.COMPOSER_QA==='style')for(const css of ['case-composer','creation-composer'])
          await p.addStyleTag({path:'src/commerce/components/commerce-agent/'+css+'.css'});
        const editor=p.locator('.ca-editor:visible').first();
        const shell=editor.locator(gate?'.ca-director-composer':'.ca-prompt-box').first();
        const checkText=async element=>{
          const color=await element.evaluate(el=>getComputedStyle(el).color);
          const rgb=color.match(/[0-9.]+/g).slice(0,3).map(Number);
          const lum=rgb.reduce((l,n,i)=>l+[.2126,.7152,.0722][i]*Math.pow(((n/255)+.055)/1.055,2.4),0);
          assert.ok(mode==='dark'?lum>.31:lum<.19,'heading '+name+' '+mode+' '+color);
        };
        const stats=()=>input.evaluate(el=>{
          const root=el.closest('.ca-director-composer,.ca-prompt-box'),txt=getComputedStyle(el),outer=getComputedStyle(root);
          const pos=node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round);};
          const foot=root.querySelector(':scope>footer,.ca-prompt-bottom'),buttons=[...root.querySelectorAll('.ca-director-add>span:last-child,footer>button,.ca-prompt-bottom>button')].map(pos);
          return {bounds:pos(root),text:pos(el),footer:foot&&pos(foot),buttons,outline:txt.outline,innerShadow:txt.boxShadow,
            border:outer.borderColor,bg:outer.backgroundColor,focus:outer.boxShadow,lines:Math.round(el.clientHeight/parseFloat(txt.lineHeight)),font:txt.fontSize,
            scroll:el.scrollHeight>el.clientHeight,overflow:root.scrollWidth-root.clientWidth,color:txt.color};
        });
        for(const [w,h] of [[1440,900],[1152,720]]){
          await p.setViewportSize({width:w,height:h});
          await input.fill('');
          await input.blur();
          await p.waitForTimeout(240);
          const empty=await stats();
          await input.fill(draft.repeat(10));
          await input.click();
          await input.press('Control+Home');
          await p.waitForTimeout(300);
          if(!await input.evaluate(el=>el===document.activeElement)){await input.click();await p.waitForTimeout(250);}
          const full=await stats();
          result.surfaces.push({name,w,h,bg:full.bg,empty,full});
          await (gate?editor:shell).screenshot({path:path.join(output,mode+'-'+name+'-'+w+'.png')});
          if(!baseline){
            assert.ok(await input.evaluate(el=>el===document.activeElement),'typing focus retained '+name);
            assert.equal(full.innerShadow,'none');assert.match(full.outline,/none/);
            assert.ok(full.border!==empty.border||full.focus!==empty.focus,'visible outer focus');
            assert.ok(full.lines>=4&&full.scroll&&full.overflow<=1,name+' room for draft');
            assert.ok(full.text[1]+full.text[3]<=full.footer[1]+1,'bottom padding');
            assert.ok(full.bounds[1]+full.bounds[3]<=h+2,'visible controls');
            if(gate){
              const labels=full.buttons.slice(0,3);
              assert.equal(labels.length,3);
              assert.ok(labels.every((r,i)=>!i||labels[i-1][0]+labels[i-1][2]<r[0]),'separate attachment labels');
              assert.equal(full.text[3]%24,0,'complete lines of type');
              await checkText(p.locator('.vs-welcome h2'));
              const settings=p.getByRole('button',{name:'配置脚本语言和视频时长'});
              await settings.click();await p.locator('.cs-script-parameters').waitFor();
              await p.locator('.cs-script-parameters').screenshot({path:path.join(output,mode+'-script-settings-'+w+'.png')});
              await p.keyboard.press('Escape');await p.locator('.cs-script-parameters').waitFor({state:'hidden'});
              assert.equal(await editor.locator('.cb-trigger,.ca-director-film-plan,select[aria-label*=视频模型]').count(),0);
              await input.fill('');
              await settings.click();
              const seconds=p.getByRole('slider',{name:'脚本对应视频时长'});
              await seconds.press('End');await seconds.press('ArrowLeft');
              assert.equal(await seconds.inputValue(),'89');
              await p.keyboard.press('Escape');
              await input.focus();await p.waitForTimeout(340);
              const capture=async suffix=>editor.screenshot({path:path.join(output,mode+'-spoken-89-'+w+'-'+suffix+'.png')});
              await capture('empty');
              const align=await editor.evaluate(el=>{
                const rect=q=>el.querySelector(q).getBoundingClientRect();
                const box=rect('.ca-director-composer'),area=rect('textarea[aria-label="编导聊天输入"]'),foot=rect('.ca-director-composer>footer');
                const slot=rect('.ca-director-add'),exit=rect('.ca-director-exit');
                const css=q=>getComputedStyle(el.querySelector(q));
                return {sameSurface:css('.ca-director-composer').backgroundColor===getComputedStyle(el).backgroundColor,
                  textOutline:css('textarea[aria-label="编导聊天输入"]').outlineStyle,shadow:css('.ca-director-composer').boxShadow,
                  inner:[slot.left-area.left,foot.left-area.left,foot.right-area.right],
                  outer:[exit.left-box.left,exit.right-box.right],
                  collision:slot.bottom>area.top||area.bottom>foot.top||exit.bottom>box.top||foot.bottom>box.bottom};
              });
              await input.fill(draft.repeat(10));await input.focus();await p.waitForTimeout(300);
              const long=await stats();await capture('full');
              assert.ok(align.sameSurface&&align.shadow==='none'&&align.textOutline==='none','one neutral edge');
              assert.ok(!align.collision&&align.inner.concat(align.outer).every(x=>Math.abs(x)<=1),'align composer');
              assert.ok(long.scroll&&long.text[1]+long.text[3]<=long.footer[1]&&long.innerShadow==='none');
              const session=()=>editor.locator('.ca-director-conversation').getAttribute('data-conversation-id');
              const id=await session();
              await editor.getByRole('button',{name:'退出编导'}).click();
              const model=p.getByTestId('commerce-video-model-trigger'),settingsButton=p.getByTestId('commerce-video-settings-trigger');
              await settingsButton.filter({hasText:'89s'}).waitFor();
              await model.click();await p.getByTestId('commerce-video-model-list').waitFor();
              await model.click();await settingsButton.click();await p.getByRole('dialog',{name:'视频设置'}).waitFor();
              await p.keyboard.press('Escape');
              await editor.locator('.ca-prompt-bottom').getByText('超级编导',{exact:true}).click();
              await input.waitFor();assert.equal(await input.inputValue(),draft.repeat(10));assert.equal(await session(),id);
              assert.equal(await model.count(),0);
              result.longScripts??=[];result.longScripts.push({w,h,align,lines:long.lines,retained:true});
              await settings.click();await seconds.press('Home');
              for(let k=Number(await seconds.inputValue());k<15;k++)await seconds.press('ArrowRight');
              await p.keyboard.press('Escape');
            }else{
              const settings=p.getByTestId('commerce-'+name+'-settings-trigger');
              await settings.click();
              const pop=p.getByRole('dialog',{name:name==='video'?'视频设置':'图片设置'});
              await pop.waitFor();
              await checkText(pop.locator('h3').first());
              await pop.screenshot({path:path.join(output,mode+'-'+name+'-settings-'+w+'.png')});
              await p.keyboard.press('Escape');await pop.waitFor({state:'hidden'});
            }
            assert.equal(await input.inputValue(),draft.repeat(10));
          }
        }
        await p.setViewportSize({width:1440,height:900});
      }
      await ctx.close();
    }
    if(!process.env.COMPOSER_QA)assert.notEqual(report.themes[0].surfaces[0].bg,report.themes[1].surfaces[0].bg);
    assert.deepEqual(report.errors,[]);
    assert.ok(!report.blocked.includes('/api/commerce/jobs')&&!report.blocked.includes('/api/commerce/quotes'));
    report.passed=!['before','observe'].includes(process.env.COMPOSER_QA);
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(output,'composer.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({build:report.build,themes:report.themes.map(t=>[t.mode,t.surfaces.length]),passed:report.passed}));
  }
}
