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
  const output=path.resolve('.codex-evidence','brief-'+version.buildId);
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
        if(!['GET','HEAD'].includes(req.method())){report.blocked.push(url.pathname);return route.abort();}
        return route.continue();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(14500);
      p.on('pageerror',e=>report.errors.push(e.name));
      const before=process.env.BRIEF_BASELINE==='1';
      for(const [name,url] of [
        ['video','video-generation?mode=direct'],['image','image-generation'],['director','video-generation?mode=director&scene=drama-office'],['detail','ecommerce-image-set']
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
        if((name==='video'||name==='director')&&!before){
          const input=p.getByLabel(name==='director'?'编导聊天输入':'视频创作要求',{exact:true});
          await input.waitFor();
          const text='## 视频总览\n镜头 1：推近杯口\n镜头 2：停在蓝色细线。';
          await input.fill(text);
          const editor=p.locator('.ca-editor');
          assert.equal(await editor.locator('.cb-trigger,dialog.cb-dialog,.ca-director-film-plan').count(),0);
          assert.equal(await input.inputValue(),text);
          assert.equal(await editor.getByTestId('commerce-video-model-trigger').count(),name==='video'?1:0);
          assert.equal(await editor.getByTestId('commerce-video-settings-trigger').count(),name==='video'?1:0);
          assert.equal(await editor.getByText('退出编导',{exact:true}).count(),name==='director'?1:0);
          assert.ok(!report.blocked.includes('/api/commerce/jobs')&&!report.blocked.includes('/api/commerce/quotes'));
          result.surfaces.push({name,states:['inline'],bg:await editor.evaluate(e=>getComputedStyle(e).backgroundColor)});
          continue;
        }
        if(name==='director')await p.getByLabel('编导聊天输入').waitFor();
        const trigger=p.locator('button.cb-trigger:visible').first();
        await trigger.click();
        const dialog=p.locator('dialog.cb-dialog');
        await dialog.waitFor();
        const options=dialog.locator('.cb-options button'),inputs=dialog.locator('textarea');
        const visual=name==='image'||name==='detail';
        assert.equal(await options.count(),visual?2:3);
        const values={name,states:[]};result.surfaces.push(values);
        if(!visual)await options.nth(1).click();
        await dialog.screenshot({path:path.join(output,mode+'-'+name+'.png')});
        const measure=await dialog.evaluate(el=>{
          const css=selector=>getComputedStyle(el.querySelector(selector));
          const rgb=v=>v.match(/\d+(?:\.\d+)?/g).slice(0,3).map(n=>Number(n)/255);
          const l=v=>rgb(v).reduce((s,c,i)=>s+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4),0);
          const ratio=(a,b)=>Number(((Math.max(l(a),l(b))+.05)/(Math.min(l(a),l(b))+.05)).toFixed(2));
          const bg=getComputedStyle(el).backgroundColor;
          return {title:el.querySelector('h2').innerText,bg,font:css('label').fontSize,body:ratio(css('label').color,bg),hint:ratio(css('small').color,bg),
            primary:ratio(css('.cb-use').color,css('.cb-use').backgroundColor),size:[el.clientWidth,el.clientHeight],
            centered:Math.abs(el.getBoundingClientRect().x+el.offsetWidth/2-innerWidth/2)<2,overflow:el.scrollWidth>el.clientWidth+1,focused:el.contains(document.activeElement)};
        });
        Object.assign(values,measure);
        if(!before){
          assert.ok(measure.body>=4.5&&measure.hint>=4.5&&measure.primary>=4.5&&measure.focused&&measure.centered&&!measure.overflow);
          assert.ok(!/把好故事|让参考画面/.test(measure.title));
        }
        await inputs.first().fill('本店只售白色陶瓷杯，不得编价格。');
        await inputs.nth(1).fill('桌上留了一只旧杯，最后有人把它收起来。');
        for(let index=0;index<await options.count();index++){
          await options.nth(index).click();
          assert.equal(await options.nth(index).getAttribute('aria-pressed'),'true');
          assert.equal(await dialog.locator('.cb-use').isEnabled(),true);
          values.states.push(await options.nth(index).innerText());
        }
        for(let i=0;i<11;i++){
          await p.keyboard.press('Tab');
          assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)||document.activeElement===document.body));
        }
        await p.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        await p.waitForFunction(()=>document.activeElement?.matches('button.cb-trigger'));
        await trigger.click();
        assert.equal(await inputs.nth(1).inputValue(),'桌上留了一只旧杯，最后有人把它收起来。');
        await p.setViewportSize({width:1100,height:625});
        assert.ok(await dialog.evaluate(d=>d.clientHeight<=innerHeight&&d.querySelector('footer').getBoundingClientRect().bottom<=innerHeight&&d.querySelector('.cb-scroll').scrollWidth<=d.querySelector('.cb-scroll').clientWidth+1));
        await dialog.getByLabel('关闭案例').click();await dialog.waitFor({state:'hidden'});
        await p.setViewportSize({width:1440,height:900});
      }
      await ctx.close();
    }
    assert.notEqual(report.themes[0].surfaces[0].bg,report.themes[1].surfaces[0].bg);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(output,'brief.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({build:report.build,themes:report.themes.map(t=>[t.mode,t.surfaces.length]),passed:report.passed}));
  }
}
