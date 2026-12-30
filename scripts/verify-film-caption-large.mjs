import {chromium} from "playwright";
import {buildCaptionFixture} from "./film-caption-test-page.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {setTimeout as wait} from "node:timers/promises";
const {js,css,html}=await buildCaptionFixture();
const root=process.env.FILM_CAPTION_EVIDENCE || ".codex-evidence/film-caption-large";
const until=process.env.FILM_LARGE_UNTIL?Date.parse(process.env.FILM_LARGE_UNTIL):0, began=Date.now();
if(process.env.FILM_LARGE_UNTIL)assert.ok(Number.isFinite(until)&&until>began&&until<began+12*3600000);
const id=until?'大项目定位长测':'大项目定位短测';
const folder=path.join(root,'selection-downloads');
await mkdir(folder,{recursive:true});
const format=(index)=>String(index).padStart(12,'0');
const shots=Array.from({length:120},(_,i)=>({
  id:"d12a0000-0000-4000-8000-"+format(i+1),title:"第 "+(i+1)+" 镜 · 水面与天光",narration:"潮水在月光下悄悄涨了起来，远处有一座灯塔。海鸟飞过，水面传来一声汽笛。".repeat(1+i%3),
  sequence:i+1,aspectRatio:"9:16",durationSeconds:14,metadata:{},revision:1,
}));
const assets=shots.map((shot,i)=>({id:"d12a0000-0000-4000-9000-"+format(i+1),shotId:shot.id,assetRole:"video",
  stableUri:"object://tencent_cos/large-"+i,previewUrl:"",byteSize:1000000,metadata:{durationSeconds:14}}));
const clips=Array.from({length:240},(_,i)=>({
  id:"edit-"+format(i+1),shotId:shots[i%120].id,assetId:assets[i%120].id,enabled:true,
  startSeconds:i%3*.1,endSeconds:10.75+i%5*.25,...(i%7===3?{captionText:""}:{}),
}));
const versions=clips.map((c,i)=>c.captionText??shots[i%120].narration);
const browser=await chromium.launch({headless:true,downloadsPath:folder});
const ctx=await browser.newContext({locale:"zh-CN",acceptDownloads:true,viewport:{width:1440,height:900},reducedMotion:"reduce"});
const page=await ctx.newPage();
page.setDefaultTimeout(12000);
const problems=[], cells=[],record=[];
let downloads=0,reads=0,mutations=0;
const result=async (status)=>{
 const sample=cells.slice().sort((a,b)=>a-b);
 const summary={status,selectedRowChecked:true,started:new Date(began),checked:new Date(),end:until?new Date(until):null,iterations:record.length,shots:120,clips:240,
    inputCount:sample.length,inputMeasurement:"Input event through two animation frames in headless Chromium (ms)",
    p50:sample[Math.floor(sample.length*.5)],p95:sample[Math.floor(sample.length*.95)],max:sample.at(-1),
    reopens:reads-1,downloads,mutations,problems,externalRequests:0,last:record.at(-1)};
 await writeFile(path.join(root,id+".json"),JSON.stringify(summary,null,2));
 if(status!=="running")console.log(JSON.stringify(summary));
};
page.on("pageerror",e=>problems.push(e.name));
await ctx.route("**/*",route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!=="https://large-film.test"||req.method()!=="GET"){mutations++;return route.abort()}
  if(url.pathname==="/app.js")return route.fulfill({contentType:"text/javascript",body:js});
  if(url.pathname==="/app.css")return route.fulfill({contentType:"text/css",body:css});
  if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:html});
  if(url.pathname.endsWith("/production")){
    reads++;
    return route.fulfill({json:{shots,assets,timeline:clips,timelineSaved:true,projectRevision:17,jobs:[]}});
  }
  problems.push('unexpected route');
  return route.abort();
});
const b=name=>page.getByRole("button",{name,exact:typeof name==="string"});
const editor=page.getByTestId("film-caption-editor");
const input=page.getByLabel("当前片段字幕");
const list=page.getByRole("group",{name:"按成片顺序选择片段"}).locator("button");
async function fieldValue(){return input.inputValue()}
try{
 await page.goto("https://large-film.test/");
 await b(/字幕校对/).click();
 await editor.waitFor();
 assert.equal(await list.count(),240);
 assert.equal(await input.inputValue(),versions[0]);
 for(let k=0;;k++){
   const width=[1440,1024,1920,1280][k%4];
   await page.setViewportSize({width,height:width===1024?768:930});
   const i=k===0?239:((k*89+13)%240);
   await list.nth(i).click();
   assert.equal(await fieldValue(),versions[i]);
   assert.equal(await list.nth(i).getAttribute("aria-pressed"),"true");
   const sample="水面回声第"+(k+1)+"次。第"+(i+1)+"个片段，潮来潮往。";
   await input.evaluate(e=>{window.proofTimes=[];e.oninput=()=>{const t=performance.now();requestAnimationFrame(()=>requestAnimationFrame(()=>window.proofTimes.push(Math.round((performance.now()-t)*10)/10)))}})
   await input.fill(sample);
   await input.press("End");
   await input.pressSequentially("1234",{delay:75});
   await page.waitForFunction(()=>window.proofTimes.length===5);
   const times=await page.evaluate(()=>window.proofTimes.slice());
   cells.push(...times);
   versions[i]=sample+"1234";
   assert.equal(await fieldValue(),versions[i]);
   const other=(i+120)%240;
   await list.nth(other).click();
   assert.equal(await fieldValue(),versions[other]);
   await list.nth(i).click();
   assert.equal(await fieldValue(),versions[i]);
   if(k%3===0){
     await b("切换步骤").click();
     await editor.waitFor({state:"detached"});
     await b("切换步骤").click();
     await input.waitFor();
     assert.equal(await fieldValue(),versions[i]);
     assert.equal(await list.nth(i).getAttribute("aria-pressed"),"true");
   }
   const visible = await list.nth(i).evaluate(e=>{
     const list=e.parentElement, r=e.getBoundingClientRect(), p=list.getBoundingClientRect();
     return r.left >= p.left-1 && r.right <= p.left+list.clientWidth+1 &&
       r.top >= p.top-1 && r.bottom <= p.top+list.clientHeight+1;
   });
   assert.equal(visible,true,"The selected edit must be visible after reopening, without jumping the page");
   if(k%4===0){
     const [file]=await Promise.all([page.waitForEvent("download"),b("导出草稿 SRT").click()]);
     const srt=await readFile(await file.path(),"utf8");
     const cues=srt.split("\n\n");
     const restored=cues.map(c=>c.split("\n").slice(2).join("")).join("");
     assert.equal(restored===versions.join(""),true,"Every caption must be present in clip order, ignoring SRT counters and time codes");
     assert.ok(cues.length>=230);
     assert.equal(await list.count(),240);
     await file.delete();downloads++;
   }
   const dimensions=await editor.evaluate(e=>({overflow:document.documentElement.scrollWidth-window.innerWidth,internal:e.scrollWidth-e.clientWidth,nodes:e.getElementsByTagName("*").length}));
   assert.ok(dimensions.overflow<2&&dimensions.internal<2);
   assert.deepEqual(problems,[]);
   assert.equal(mutations,0);
   record.push({iteration:k,shot:i%120,clip:i,width,dimensions});
   if(!k)await editor.screenshot({path:path.join(root,id+"-240片段.png")});
   if(!until&&k>=5)break;
   if(until){
     await result("running");
     const remaining=until-Date.now();if(remaining<9000)break;
     await wait(Math.min(84600,remaining-6000));
   }
 }
 await result("passed");
}catch(error){
 problems.push(String(error).slice(0,200));await result("failed");throw error;
}finally{await browser.close()}
