// Run with with-local-customer-session.mjs. Only published gallery images are delayed.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';

export async function main(args){
 const origin=process.env.LOCAL_NAV_ORIGIN;
 assert.equal(origin,'http://127.0.0.1:5000');
 const token=process.env.R267_CUSTOMER_TOKEN;
 const user=JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER||'{}');
 assert.ok(token&&user.role==='student');
 const dir=resolve(args.find(s=>s.startsWith('--folder='))?.slice(9)||'');
 assert.ok(dir.startsWith(resolve('.codex-evidence')+sep));
 await mkdir(dir,{recursive:true});
 const browser=await chromium.launch({headless:true});
 const result=[];
 try{
  for(const [width,height,mode] of [[1920,1080,'deferred'],[1440,900,'normal'],[1280,800,'reduced'],[390,844,'mobile']]){
   const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',reducedMotion:mode==='reduced'?'reduce':'no-preference'});
   await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
   await ctx.addInitScript(({token,user})=>{
     localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
   },{token,user});
   let blocked='',slow='',retry=false,release;
   const waiting=new Promise(resolve=>{release=resolve});
   const page=await ctx.newPage();
   page.setDefaultTimeout(20000);
   const errors=[];
   page.on('pageerror',e=>errors.push(e.name));
   await ctx.route('**/*',async route=>{
     const req=route.request(),url=new URL(req.url());
     if(url.origin!==origin||!['GET','HEAD','OPTIONS'].includes(req.method()))return route.abort();
     if(mode==='deferred'&&url.pathname.startsWith('/commerce/discovery/media/')){
       if(!slow)slow=url.pathname;
       else if(!blocked&&slow!==url.pathname)blocked=url.pathname;
       if(slow===url.pathname&&!retry)await waiting;
       if(blocked===url.pathname&&!retry)return route.fulfill({status:404,body:''});
     }
     return route.continue();
   });
   await page.addInitScript(()=>{
     window.samples=[];
     const sample=()=>{
       const grid=document.querySelector('.cs-feed .cd-gallery-grid');
       if(grid?.children.length>0){
         const data=Array.from(grid.children).slice(0,12).map(el=>{
           const r=el.getBoundingClientRect(),style=getComputedStyle(el);
           return [Math.round(r.x),Math.round(r.y),Math.round(r.height),style.transitionDuration,el.querySelector('img')?.dataset.decoded];
         });
         window.samples.push([Math.round(performance.now()),data]);
       }
       if(window.samples.length<230)requestAnimationFrame(sample);
     };requestAnimationFrame(sample);
   });
   await page.goto(origin+'/commerce',{waitUntil:'domcontentloaded'});
   const grid=page.locator('.cs-feed .cd-gallery-grid');
   await grid.locator('article').first().waitFor();
   await grid.evaluate(node=>node.scrollIntoView({block:'start',behavior:'instant'}));
   const ready=grid.locator('.cd-card img[data-decoded=true]');
   await ready.nth(4).waitFor();
   if(mode==='deferred'){
     const retryButton=grid.getByRole('button',{name:/^重试封面/}).first();
     await retryButton.waitFor();
     await page.screenshot({path:join(dir,'flow-wait.jpg'),quality:76});
     retry=true;release();
     await retryButton.click();
     await grid.locator('img[data-decoded=true]').nth(9).waitFor();
     await page.screenshot({path:join(dir,'flow-during.jpg'),quality:76});
   }
   await page.waitForTimeout(1550);
   const count=await grid.locator('article').count();
   const check=await grid.evaluate(node=>{
     const box=node.getBoundingClientRect();
     const rects=Array.from(node.children).map(el=>el.getBoundingClientRect());
     return {
       collisions:rects.filter((a,i)=>rects.slice(0,i).some(b=>a.right>b.left+1&&b.right>a.left+1&&a.bottom>b.top+1&&b.bottom>a.top+1)).length,
       outside:rects.filter(r=>r.x<box.x-1||r.right>box.right+1).length,
       pageOverflow:document.documentElement.scrollWidth>innerWidth+1,
       unresolved:rects.filter((r,i)=>r.bottom>0&&r.top<innerHeight&&node.children[i].querySelector('img')?.dataset.decoded!=='true').length,
       motion:getComputedStyle(node.children[0]).transitionDuration,
     };
   });
   const samples=await page.evaluate(()=>window.samples);
   const moved=samples.some(([,cards])=>cards.some((v,i)=>Math.abs(v[0]-(samples[0]?.[1][i]?.[0]??v[0]))>30));
   const reflow=samples.some(([,cards])=>cards.some((v,i)=>Math.abs(v[2]-(samples[0]?.[1][i]?.[2]??v[2]))>45));
   await writeFile(join(dir,'positions-'+width+'.json'),JSON.stringify(samples));
   await page.screenshot({path:join(dir,'flow-'+width+'.jpg'),quality:81});
   result.push({width,mode,count,errors,moved,reflow,...check});
   await writeFile(join(dir,'gallery.json'),JSON.stringify(result,null,2));
   console.log(JSON.stringify(result.at(-1)));
   assert.ok(count>6&&!check.collisions&&!check.outside&&!check.unresolved&&!check.pageOverflow&&!errors.length);
   if(mode==='deferred')assert.ok(reflow&&moved&&check.motion.includes('0.3s'));
   if(mode==='reduced')assert.ok(!check.motion.includes('0.3s'));
   for(const label of ['视频','图片','画布','发现']){
     await page.getByRole('tab',{name:label,exact:true}).click();
     await grid.locator('article').first().waitFor();
   }
   await grid.locator('.cd-card-open').first().click();
   await page.locator('.cd-dialog').waitFor();
   await page.keyboard.press('Escape');
   await page.locator('.cd-dialog').waitFor({state:'hidden'});
   await ctx.close();
  }
   if(process.env.COMMERCE_RECORD_FEED==='1')await recordFeed(browser,dir,origin,token,user);
 }finally{await browser.close();}
}

// Record real Chromium frames. Only the test network is delayed, never the UI's clock.
async function recordFeed(browser,dir,origin,token,user){
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 await ctx.addInitScript(({token,user})=>{
   if(location.origin!=='http://127.0.0.1:5000')return;
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
 },{token,user});
 const page=await ctx.newPage();
 let release,index=0;
 const start=new Promise(resolve=>{release=resolve;});
 await ctx.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.origin!==origin||!['GET','HEAD','OPTIONS'].includes(r.request().method()))return r.abort();
   if(url.pathname.startsWith('/commerce/discovery/media/')){
      const i=index++;
      await start;
      await new Promise(resolve=>setTimeout(resolve,(i%6)*135+Math.floor(i/6)*28));
   }
   return r.continue();
 });
 await page.goto(origin+'/commerce',{waitUntil:'domcontentloaded'});
 const grid=page.locator('.cs-feed .cd-gallery-grid');
 await grid.locator('article').first().waitFor();
 await grid.evaluate(el=>el.scrollIntoView({behavior:'instant',block:'start'}));
 const cdp=await ctx.newCDPSession(page),frames=[];
 cdp.on('Page.screencastFrame',({sessionId,data,metadata})=>{
   frames.push({at:metadata.timestamp,frame:Buffer.from(data,'base64')});
   void cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
 });
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:87,everyNthFrame:1});
 await page.waitForTimeout(380);release();
 await grid.locator('img[data-decoded=true]').nth(11).waitFor();
 await page.waitForTimeout(1600);
 await cdp.send('Page.stopScreencast');
 assert.ok(frames.length>6);
 const movie=[];
 for(let n=0,i=0;n<Math.ceil((frames.at(-1).at-frames[0].at+1.25)*30);n++){
   while(i+1<frames.length&&frames[i+1].at<=frames[0].at+n/30)i++;
   movie.push(frames[i].frame);
 }
 const {execFileSync}=await import('node:child_process');
 const ffmpeg=(await import('ffmpeg-static')).default;
 execFileSync(ffmpeg,['-y','-v','error','-f','image2pipe','-framerate','30','-i','pipe:0','-vf','crop=1328:900:84:0,format=yuv420p','-an','-c:v','libx264','-threads','2','-crf','17','-movflags','+faststart',join(dir,'feed.mp4')],{input:Buffer.concat(movie),windowsHide:true});
 console.log('gallery recording frames',frames.length,'seconds',movie.length/30);
 await ctx.close();
}
