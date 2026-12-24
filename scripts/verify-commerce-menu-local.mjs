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
  const output=path.resolve('.codex-evidence','menu-'+version.buildId);
  fs.mkdirSync(output,{recursive:true});
  const report={build:version.buildId,version:version.sourceVersion,themes:[],errors:[],blocked:[],passed:false};
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const mode of ['light','dark']){
      const result={mode,images:[],videos:[],catalog:[]};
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
      const catalog=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/commerce/v1/director-catalog'&&r.ok());
      await p.goto(base+'/commerce/toolbox/video-generation?mode=direct',{waitUntil:'domcontentloaded'});
      const {directors}=await (await catalog).json();
      result.catalog=directors.map(({key,name,category,default:general})=>({key,name,category,general:!!general}));
      await p.locator('body[data-commerce-appearance]').waitFor();
      if(await p.locator('body').getAttribute('data-commerce-appearance')!==mode){
        const account=p.locator('.ca-rail [aria-label="账户菜单"]').first();
        await account.click();
        await p.getByRole('switch',{name:'深色模式'}).click();
        await account.click();
      }
      await p.locator('body[data-commerce-appearance="'+mode+'"]').waitFor();
      const nav=p.locator('.cs-scenes-nav[aria-label="视频场景"]');
      await nav.locator('section button b').first().waitFor();
      result.videos=await nav.locator('section button').evaluateAll(els=>els.map(el=>({
        category:el.closest('section').querySelector('h3').innerText,name:el.querySelector('b').innerText
      })));
      assert.ok(result.videos.length>=54,'video entries lost');
      for(let i=0;i<result.videos.length;i++){
        const item=nav.locator('section button').nth(i);
        assert.equal(await item.locator('b').innerText(),result.videos[i].name);
        const prior=p.url();
        await item.click();
        await p.waitForURL(url=>url.href!==prior&&url.searchParams.has('scene'),{timeout:5500});
        result.videos[i].scene=new URL(p.url()).searchParams.get('scene');
      }
      assert.equal(new Set(result.videos.map(i=>i.scene)).size,result.videos.length);
      await p.goto(base+'/commerce/toolbox/image-generation',{waitUntil:'domcontentloaded'});
      await p.locator('body[data-commerce-appearance="'+mode+'"]').waitFor();
      const side=p.locator('.cs-scenes-nav[aria-label="图片工具"] section button');
      await side.first().waitFor();
      const imageTrigger=p.locator('.ca-rail').getByRole('button',{name:/^AI\s*图片$/}).first();
      await imageTrigger.hover();
      const menu=p.getByRole('menu',{name:'AI 图片生成技能'});
      await menu.getByRole('menuitem').first().waitFor();
      result.images=await menu.getByRole('menuitem').evaluateAll(els=>els.map(el=>({
        category:el.closest('section').querySelector('h3').innerText,name:el.innerText.trim(),tool:new URL(el.href).searchParams.get('tool')
      })));
      assert.ok(result.images.length>=11&&result.images.every(i=>i.tool));
      assert.equal(new Set(result.images.map(i=>i.tool)).size,result.images.length);
      await menu.getByRole('menuitem').first().press('Escape');
      await menu.waitFor({state:'hidden'});
      result.imagePage=await side.locator('b').allInnerTexts();
      assert.deepEqual(result.imagePage.slice().sort(),result.images.map(i=>i.name).sort());
      for(let i=0;i<result.imagePage.length;i++){
        await side.nth(i).click();
        const key=result.images.find(item=>item.name===result.imagePage[i]).tool;
        await p.waitForURL(url=>url.searchParams.get('tool')===key,{timeout:5500});
      }
      await ctx.close();
    }
    for(const key of ['videos','images','catalog','imagePage'])assert.deepEqual(report.themes[0][key],report.themes[1][key]);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(output,'menu.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({build:report.build,menus:report.themes.map(t=>[t.mode,t.videos.filter(i=>i.scene).length,t.images.length]),passed:report.passed}));
  }
}
