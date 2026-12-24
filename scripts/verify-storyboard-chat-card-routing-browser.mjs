import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from 'playwright';
const base='http://127.0.0.1:5000';
const output=new URL('../.codex-evidence/segment-routing-20261210/',import.meta.url);
await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
const cases=[];
const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
assert.ok(token, 'Run under with-local-admin-session.mjs');
const {user}=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY);
assert.ok(user?.id);
const actorIds=['agent-1785658026345-k6yy99','agent-1785688061259-4xww99','agent-1786843330392-emdjv2','agent-1786633444187-594spj','agent-1793171231055-r9qzu6','agent-1793173660476-ci8pl8'];
const titles=['2D文案影像架构师 (升级)','3D文案影像架构师 (升级)','3D故事导演｜高能版','3D故事导演｜电影叙事','爆梗分镜导演','3D故事导演｜原版微调测试版'];
const images=['分镜一：桥边挥手。','分镜二：小狗抬头。'], videos=['视频一：镜头缓推，向桥上挥手。','视频二：镜头拉远，小狗抬头。'];
const fence = s=>'\x60\x60\x60text\n'+s+'\n\x60\x60\x60';
const labels=['普通模式','角色参考模式','串联模式','普通模式'];
const errors=[];
const version=await (await fetch(base+'/api/version')).json();
try{
for(let k=0;k<=actorIds.length;k++) {
  const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
  const ambiguous=k===actorIds.length;
  const id=ambiguous?actorIds[2]:actorIds[k], convId='c3036ce0-2026-4310-8bac-00000000000'+k;
  const reply=(ambiguous?'模式：普通模式\n模式：串联模式\n':k>=2?'模式：'+labels[k-2]+'\n':'')+(k===3?'视觉资产：宠物 · 小狗\n三视图生图 Prompt\n蓝项圈，小狗三视图。\n':'')+
    videos.map((v,i)=>'**段落 '+(i+1)+'**：【'+['挥手。','抬头。'][i]+'】\n'+(k>=2?'生图 Prompt\n'+fence(images[i])+'\n图生视频 Prompt\n':k===0?'文生视频提示词：\n':'')+fence(v)).join('\n');
  const now=new Date().toISOString();
  const conv={id:convId,agent_id:id,title:'分镜验收',updated_at:now,created_at:now,last_message:'提示词',messages:[
    {id:'test-user',role:'user',content:'帮我做分段提示词。',created_at:now},{id:'test-assistant',role:'assistant',agent_id:id,content:reply,created_at:now}]};
  const projects=new Map();
  const apiPaths=new Set();const denies=[];
  await context.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
  await context.addInitScript(({user,convId,token})=>{
    localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));
    sessionStorage.setItem('entered_app','1');localStorage.setItem('active_view','chat');
    localStorage.setItem('active_conversation_id',convId);
  },{user,convId,token});
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin!==base)return route.abort();
    if(!p.startsWith('/api/'))return route.continue();
    apiPaths.add(p);
    const json=(data,status=200)=>route.fulfill({json:data,status});
    if(p==='/api/auth/me')return json({success:true,user});
    if(p==='/api/conversations/history')return json(url.searchParams.has('id')?{conversation:conv}:{conversations:[conv]});
    if(p==='/api/bots')return json({agents:actorIds.map((id,i)=>({id,bot_id:id,name:titles[i],source:'llm',category:'分镜',is_active:true,user_access:'available',preset_fields:[],output_style:{}}))});
    if(p==='/api/storyboard/projects'){
      if(req.method()==='POST'){const d=req.postDataJSON().document,old=projects.get(d.id);const record={id:d.id,revision:(old?.revision||0)+1,title:d.title,createdAt:now,updatedAt:now,cardCount:d.cards.length,document:d};projects.set(d.id,record);return json({project:record});}
      const id=url.searchParams.get('id');return id?(projects.has(id)?json({project:projects.get(id)}):json({code:'PROJECT_NOT_FOUND'},404)):json({projects:[...projects.values()],nextOffset:null});
    }
    if (['/api/cover-models','/api/video/models','/api/member-permissions'].includes(p) && req.method()==='GET') {
      return route.continue();
    }
    if(/generate|^\/api\/llm$|payment/.test(p)&&req.method()==='POST')denies.push(p);
    return json({success:true,settings:{},projects:[],tasks:[],categories:[],assets:[],presets:[],credits:1000,notifications:[],announcements:[]});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));page.on('pageerror',e=>errors.push(e.message));
  try {
    await page.goto(base);const tools=page.getByRole('button',{name:'创作工具',exact:true}).last();await tools.click();
    if(ambiguous){
      assert.equal(await page.getByRole('menuitem',{name:'推送到分镜工作台'}).isDisabled(),true);
      await page.getByRole('status').filter({hasText:'回复声明了多种创作模式'}).waitFor();
      assert.equal(projects.size,0);
      cases.push({invalid:'多种模式',blocked:true});continue;
    }
    if(k<2){
      await page.getByRole('button',{name:'推送到视频制作'}).click();await page.waitForURL('**/video');
      await page.waitForFunction(v=>[...document.querySelectorAll('textarea')].some(t=>t.value===v),videos[1]);
      const values=await page.locator('textarea').evaluateAll(list=>list.map(n=>n.value).filter(Boolean));assert.deepEqual(values.slice(0,2),videos);
    }else{
      const opened=context.waitForEvent('page');await page.getByRole('menuitem',{name:'推送到分镜工作台'}).click();
      const work=await opened;await work.waitForURL('**/storyboard-workbench?**');work.setDefaultTimeout(18000);
      await work.waitForFunction(v=>[...document.querySelectorAll('textarea')].some(t=>t.value===v),videos[1],{timeout:22000});
      for(let i=0;i<2;i++){assert.equal(await work.getByLabel('分段'+(i+1)+'生图提示词',{exact:true}).inputValue(),images[i]);assert.equal(await work.getByLabel('分段'+(i+1)+'视频提示词',{exact:true}).inputValue(),videos[i]);}
      const expected=k===3?'角色参考':labels[k-2];
      assert.equal(await work.getByTestId('storyboard-mode-toggle').getByRole('button',{name:expected,exact:true}).getAttribute('aria-pressed'),'true');
      await work.waitForURL('**/storyboard-workbench?projectId=*');
      if(k===3)assert.ok([...projects.values()].some(p=>p.document.visualAssetPlan.assets.some(a=>a.referencePrompts[0].prompt==='蓝项圈，小狗三视图。')));
      if(k===2){

        await work.waitForFunction(()=>{const prices=[...document.querySelectorAll('.sbw-model-price')].map(el=>el.textContent);return prices.some(s=>s.includes('/秒'))&&prices.some(s=>s.includes('/次'));},null,{timeout:30000});
        const modelPrices=await work.locator('.sbw-model-price').allTextContents();
        assert.ok(modelPrices.some(x=>x.includes('/次')) && modelPrices.some(x=>x.includes('/秒')),modelPrices.join(','));
        const rec=[...projects.values()].find(p=>p.document.cards.length===2);
        assert.ok(rec);
        rec.document.cards[0]={...rec.document.cards[0],imageUrl:'/assets/tools-workbench/segment.webp',imageStatus:'done',imageBillingState:'settled',imageBilledAmount:.12};
        rec.document.cards[1]={...rec.document.cards[1],imageStatus:'failed',imageError:'上游并发已满。'.repeat(35),imageBillingState:'not_charged',imageRetryBlocked:false};
        await work.goto(base+'/storyboard-workbench?projectId='+rec.id);
        await work.getByLabel('分段2视频提示词',{exact:true}).waitFor();
        await work.waitForFunction(()=>document.querySelector('.sbw-card-details[data-error]'));
        await work.locator('.sbw-shot-card').first().locator('.sbw-shared-media-frame img').waitFor();
        const rects=await work.locator('.sbw-shot-card').evaluateAll(nodes=>nodes.map(n=>({height:n.getBoundingClientRect().height,media:n.querySelector('.sbw-shared-media-frame').getBoundingClientRect().top-n.getBoundingClientRect().top})));
        assert.ok(Math.abs(rects[0].height-rects[1].height)<2 && Math.abs(rects[0].media-rects[1].media)<2,JSON.stringify(rects));
        assert.equal(await work.locator('.sbw-shared-media-frame .sbw-preview-feedback').count(),0);
        await work.getByRole('button',{name:'分段2任务详情'}).click();
        await work.getByRole('dialog').getByText(/上游并发已满/).waitFor();
        await work.keyboard.press('Escape');await work.getByRole('dialog').waitFor({state:'detached'});await work.locator('[data-slot="dialog-overlay"]').waitFor({state:'detached'});await work.screenshot({path:'.codex-evidence/segment-routing-20261210/workbench.png'});
        cases.push({layout:rects,modelPrices});
        for(const route of ['/cover','/storyboard-workbench/history']){const response=await work.goto(base+route);assert.equal(response.status(),200);await work.locator('main,header,h1').first().waitFor({state:'attached'});}
      }
    }
    assert.deepEqual(denies,[]);cases.push({agent:titles[k],mode:k<2?'视频制作':labels[k-2],cards:2});
    console.log(JSON.stringify(cases.at(-1)));
  }catch(e){for(const tab of context.pages())console.error(tab.url(),(await tab.locator('body').innerText().catch(()=>'' )).slice(-500));console.error([...apiPaths],errors);throw e;}
  finally{await context.close();}
}
assert.deepEqual(errors,[]);
}finally{await fs.writeFile(new URL('browser-report.json',output),JSON.stringify({version,cases,errors,scope:'1440x900 Edge，本地账号、权限与模型目录只读；会话及项目写入内存，拦截生成请求'},null,2));await browser.close();}
