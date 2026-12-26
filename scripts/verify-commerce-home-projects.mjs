// Run via node --conditions=react-server scripts/with-local-customer-session.mjs.
// The browser uses the real member UI. All mutating routes are restricted to in-process
// project services with synthetic files and a new temporary database. No model calls.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {resolve,sep,join} from 'node:path';
import {require as tsRequire} from 'tsx/cjs/api';
import {chromium} from 'playwright';
import sharp from 'sharp';
import ffmpeg from 'ffmpeg-static';

export async function main(args){
 const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.R267_CUSTOMER_TOKEN;
 const user=JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER||'{}');
 assert.equal(origin,'http://127.0.0.1:5000');assert.equal(user.role,'student');assert.ok(token);
 const root=resolve(args.find(s=>s.startsWith('--folder='))?.slice(9)||'');
 assert.ok(root.startsWith(resolve('.codex-evidence')+sep));
 const dir=await mkdtemp(join(root,'handoff-test-'));
 assert.equal(globalThis.commerceDatabase,undefined);
 process.env.COMMERCE_DATA_DIR=dir;
 const load=name=>tsRequire('../src/commerce/server/'+name+'.ts',import.meta.url);
 const store=load('store');assert.equal(store.runtimeDir(),dir);
 const {storeAsset,publicAsset}=load('assets');
 const {changeChatProject,chatProjects}=load('member-chat-projects');
 const {changeSkill,readSkillLibrary}=tsRequire('../src/features/commerce-studio/member-skill-store.ts',import.meta.url);
 const {builtinSkills}=tsRequire('../src/features/commerce-studio/member-skills.ts',import.meta.url);
 const {openReferenceProject,referenceProjects}=tsRequire('../src/commerce-v2/server/reference-projects.ts',import.meta.url);
 const {publicAssist,readAssist}=load('prompt-assist');
 const {openDepthClone,readDepthClone,publicDepthClone,listDepthClones,editDepthClone}=load('depth-video-clones');
 const {startAssistPreparation,runAssistPreparation}=load('prompt-assist-reference');
 const {listDetailSets,openDetailSet,readDetailSet,publicDetailSet}=load('detail-sets');
 const owner='isolated-'+randomUUID(),assets=[],bytes=new Map();
 const photo={name:'test-product.png',mimeType:'image/png',buffer:await sharp({create:{width:200,height:200,channels:3,background:'#60a6d0'}}).png().toBuffer()};
 const videoFile=join(dir,'input.mp4');
 execFileSync(ffmpeg,['-loglevel','error','-f','lavfi','-i','testsrc2=size=320x240:rate=20:duration=5','-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',videoFile],{windowsHide:true,timeout:25000});
 const movie={name:'test-source.mp4',mimeType:'video/mp4',buffer:await readFile(videoFile)};
 const report={role:user.role,isolated:true,passed:[],paidRequests:0,errors:[],unexpected:[],open:0,detail:0};
 const save=()=>writeFile(join(dir,'journeys.json'),JSON.stringify(report,null,2));
 const passed=async name=>{report.passed.push(name);await save();console.log(name)};
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 let hold,seen,quoteCase;
 const confirmations=[],quoteInputs=[];
 try{
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
  },{token,user});
  const auth=await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token,Origin:origin},maxRedirects:0});
  assert.equal(auth.status(),200);assert.equal((await auth.json()).user.role,'user');
  await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname,post=req.method()==='POST';
   if(url.origin!==origin)return route.abort();
   const ok=json=>route.fulfill({json});
   try{
    if(p==='/api/commerce/assets'){
     if(!post)return ok({assets});
     const form=await new Response(req.postDataBuffer(),{headers:{'content-type':req.headers()['content-type']}}).formData();
     const file=form.get('file'),buffer=Buffer.from(await file.arrayBuffer());
     assert.ok(buffer.equals(photo.buffer)||buffer.equals(movie.buffer));
     const asset=publicAsset(await storeAsset(owner,buffer,file.type,file.name));
     assets.push(asset);bytes.set(asset.id,buffer);return ok({asset});
    }
    if(p.startsWith('/api/commerce/assets/')){
     const id=p.split('/').pop(),asset=assets.find(a=>a.id===id);
     return asset?route.fulfill({contentType:asset.type,body:bytes.get(id)}):route.abort();
    }
    if(p==='/api/commerce/jobs'&&!post)return ok({jobs:[]});
    // A passive estimate may fire before or during the explicit confirmation.
    // It has no quote ID and cannot be used for submission.
    if(p==='/api/commerce/quotes'&&post&&url.search==='?estimate=1'){
     const input=req.postDataJSON();
     assert.ok(['video','image'].includes(input.kind)&&!input.quoteId&&!input.clientRequestId);
     report.estimates=(report.estimates||0)+1;
     return ok({quote:{payableTotal:0.2134}});
    }
    // Exercise the browser's public fee confirmation without creating an order.
    if(p==='/api/commerce/quotes'&&post&&quoteCase){
     const body=req.postDataJSON();assert.equal(body.kind,quoteCase);
     quoteInputs.push(body);
     return ok({quote:{id:randomUUID(),model:{displayName:'本地测试模型'},billingUnit:body.tokenBilling?'token':'unit',
      payableTotal:body.tokenBilling?.maxChargeYuan??0.2134,expiresAt:Date.now()+30000}});
    }
    if(p==='/api/commerce/studio/skills'){
     if(!post)return ok(readSkillLibrary(owner));
     const action=req.postDataJSON();assert.ok(['install','open','uninstall'].includes(action.action));
     return ok(changeSkill(owner,action));
    }
    if(p==='/api/commerce/conversations'){
     if(post)return ok(changeChatProject(owner,req.postDataJSON()));
     return ok({conversations:store.list('conversations',owner),projects:chatProjects(owner)});
    }
    if(p==='/api/commerce/asset-library'&&!post)return ok({assets});
    if(p==='/api/commerce/depth-video-clones'){
     const id=url.searchParams.get('id');
     if(!post)return ok(id?{session:publicDepthClone(readDepthClone(owner,id))}:{sessions:listDepthClones(owner)});
     const body=req.postDataJSON();
     if(body.action==='open'){
      const session=openDepthClone(owner,body.contextId,body.elementMode===true,body.initial,body.remixMethod);
      report.open++;seen?.();if(hold)await hold;
      return ok({session:publicDepthClone(session)});
     }
     if(body.action==='edit')return ok({session:publicDepthClone(editDepthClone(owner,body.id,body.revision,body.changes))});
    }
    if(p==='/api/commerce/prompt-assist'){
     const body=post?req.postDataJSON():{};
     if(!post&&url.searchParams.get('view')==='projects')return ok({projects:referenceProjects(owner)});
     if(!post)return ok({session:publicAssist(readAssist(owner,url.searchParams.get('id')))});
     if(body.action==='open-reference'){
      const session=openReferenceProject(owner,body.projectId,body.newRequestId,body.approach,body.initialInstruction,body.initialMedia);
      if(body.newRequestId){report.open++;seen?.();if(hold)await hold;}
      return ok({session:publicAssist(session),projects:referenceProjects(owner)});
     }
     if(body.action==='prepare-reference'){
      const s=startAssistPreparation(owner,body.id,body.revision);
      await runAssistPreparation(owner,s.id,s.preparation.id);
      return ok({session:publicAssist(readAssist(owner,s.id))});
     }
    }
    if(p==='/api/commerce/detail-sets'){
     const id=url.searchParams.get('id');
     if(!post)return ok(id?{session:publicDetailSet(readDetailSet(owner,id))}:{sessions:listDetailSets(owner)});
     const body=req.postDataJSON();
     if(body.action==='open'){report.detail++;const session=openDetailSet(owner,body);seen?.();if(hold)await hold;return ok({session:publicDetailSet(session)});}
    }
    if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue();
    if(/jobs|quotes|submit|confirm/.test(p))report.paidRequests++;
    report.unexpected.push(p);return route.abort();
   }catch(error){report.errors.push(String(error.message).slice(0,100));return route.abort().catch(()=>{});}
  });
  const page=await ctx.newPage();page.setDefaultTimeout(13000);
  page.on('console',message=>{
   if(message.text().includes('Content Security Policy')&&message.text().includes('blob:'))report.errors.push('blocked local material');
  });
  page.on('pageerror',error=>report.errors.push(error.name));
  page.on('dialog',async dialog=>{
   if(quoteCase==='video'&&dialog.type()==='prompt'&&dialog.message().includes('最高扣款')){await dialog.accept('2');return;}
   if(quoteCase&&dialog.type()==='confirm')confirmations.push(dialog.message());
   await dialog.dismiss();
  });
  const go=path=>page.goto(origin+'/commerce'+path,{waitUntil:'domcontentloaded'});
  const home=page.getByLabel('首页创作要求',{exact:true}),chat=page.getByLabel('Agent创作要求',{exact:true});
  const asset=name=>page.locator('[title="移除 '+name+'"]').first();
  async function attach(file){
   await page.locator('input[hidden][type=file]').first().setInputFiles(file);
   await asset(file.name).waitFor();
  }
  const lead=page.locator('button.cs-lead');
  const chooseShots=()=>page.getByRole('dialog',{name:'选择复刻方式'}).getByRole('button',{name:'分镜复刻',exact:true}).click();
  const detail=page.locator('.cs-mini-grid button').filter({hasText:'商详套图'}).first();
  const thread=()=>new URL(page.url()).searchParams.get('conversation');
  const value=async (locator,expected)=>{await locator.waitFor();await page.waitForFunction(([label,value])=>document.querySelector('textarea[aria-label="'+label+'"]')?.value===value,[await locator.getAttribute('aria-label'),expected]);};
  const start=async()=>{await go('');await home.waitFor();await page.locator('.cs-composer[aria-busy=false]').waitFor();};
  const project=async path=>{
   const key=path==='/depth-video-clone'?'session':'projectId';
   await page.waitForURL(url=>url.pathname.endsWith(path)&&!!url.searchParams.get(key));
   return new URL(page.url()).searchParams.get(key);
  };
  async function cancelQuote(kind,images){
   const size=quoteInputs.length;
   quoteCase=kind;
   const generate=page.getByRole('button',{name:kind==='image'?/^立即生成图片/:/^立即生成视频/});
   await generate.click();
   await page.getByText('已取消，未提交生成任务。',{exact:false}).first().waitFor();
   quoteCase=undefined;
   assert.equal(quoteInputs.length,size+1);assert.equal(confirmations.length,size+1);
   const item=quoteInputs.at(-1);
   assert.ok(confirmations.at(-1).includes('本地测试模型'));
   assert.ok(confirmations.at(-1).includes(item.tokenBilling?'最高扣款 ¥2.00':'应付 ¥0.2134'));
   assert.equal(item.references.length,images);assert.ok(item.prompt.trim());
   for(const media of item.references)assert.ok(assets.some(a=>a.id===media.id&&a.type==='image/png'));
   assert.equal(report.paidRequests,0);assert.deepEqual(report.unexpected,[]);
   return item;
  }
  const text='保留杯盖的蓝色，按原片的节奏展示杯身。';
  await start();await home.fill(text);await attach(photo);await attach(movie);
  assert.ok(await lead.isEnabled());
  await lead.evaluate(node=>{node.click();node.click()});
  await chooseShots();
  const depthId=await project('/depth-video-clone');
  const first=publicDepthClone(readDepthClone(owner,depthId));
  assert.equal(first.config.remixMethod,'shots');assert.equal(first.config.extraInstruction,text);
  assert.equal(first.sourceAsset.name,movie.name);
  assert.equal(first.references.length,1);assert.equal(first.references[0].id,assets.find(a=>a.type==='image/png').id);
  assert.equal(report.open,1);assert.equal(listDepthClones(owner).length,1);
  await value(page.getByLabel('深度复刻补充说明',{exact:true}),text);
  await passed('首页要求、原片和商品图一并进入分镜复刻，连点只建一个');
  await page.getByRole('button',{name:'逐镜拆解与编导',exact:true}).click();
  const id=await project('/hot-video-remix');
  assert.equal(referenceProjects(owner).length,1);
  assert.equal(readAssist(owner,id).referenceVideo.assetId,first.sourceAssetId);
  assert.equal(readAssist(owner,id).references[0].id,first.references[0].id);
  await page.locator('.cs-source-summary img[alt="'+photo.name+'"]').waitFor();
  await page.reload();await page.getByRole('button',{name:'读取视频',exact:true}).click();
  await page.getByRole('button',{name:'查看参考视频拆解费用',exact:true}).waitFor({timeout:40000});
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.innerText==='查看参考视频拆解费用'&&!b.disabled),null,{timeout:40000});
  const prepared=readAssist(owner,id);
  assert.equal(prepared.preparation.status,'succeeded');assert.ok(prepared.preparation.evidence.frames.length>0);
  report.frames=prepared.preparation.evidence.frames.length;
  await passed('刷新后本地解码原片，提取画面并到达拆解报价入口');
  await start();await home.fill('仅有文字，先建项目');await lead.click();await chooseShots();
  const second=await project('/depth-video-clone');assert.notEqual(depthId,second);
  const chooser=page.getByLabel('深度复刻历史工作区',{exact:true});
  await chooser.selectOption(depthId);await value(page.getByLabel('深度复刻补充说明',{exact:true}),text);
  await page.waitForURL(url=>url.searchParams.get('session')===depthId);
  assert.equal(readDepthClone(owner,second).sourceAssetId,null);
  await passed('纯文字另建项目，切回原项目仍有原片和商品');
  for(const [button,label] of [[lead,'裂变'],[detail,'商详']]){
   await start();await home.fill('等待中修改'+label);await attach(photo);
   let release;hold=new Promise(done=>{release=done});
   const request=new Promise(done=>{seen=done});
   const reply=page.waitForResponse(r=>r.request().method()==='POST'&&/depth-video-clones|detail-sets/.test(r.url()));
   await button.click();if(button===lead)await chooseShots();
   await Promise.race([request,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('项目请求未到达')),12000);t.unref();})]);
   await home.fill('新要求'+label);release();await reply;seen=undefined;hold=undefined;
   await page.waitForTimeout(450);await value(home,'新要求'+label);assert.equal(new URL(page.url()).pathname,'/commerce');
   await button.click();if(button===lead)await chooseShots();const selected=await project(label==='裂变'?'/depth-video-clone':'/ecommerce-image-set');
   const restored=label==='裂变'?readDepthClone(owner,selected):readDetailSet(owner,selected);
   assert.equal(restored.config.extraInstruction??restored.config.extra_instruction,'新要求'+label);assert.equal(restored.references.length,1);
   await passed(label+'慢响应不抢走新输入，重新打开带入正确商品图');
  }
  await start();await home.fill('原片不能同时选两条');await attach(movie);await attach({...movie,name:'second.mp4'});
  const previous=report.open;await lead.click();await chooseShots();await page.getByText(/请保留最多 1 条参考视频/).first().waitFor();
  assert.equal(report.open,previous);await value(home,'原片不能同时选两条');await passed('多原片留在首页说明原因，不建空项目');
  const a=randomUUID();
  await go('/agent-cloud/'+a);await chat.waitFor();assert.equal(thread(),a);
  await chat.fill('A 的草稿只属于 A');await attach(photo);
  await page.locator('.ca-chat-new').click();await value(chat,'');
  const b=thread();assert.ok(b&&b!==a);assert.equal(await asset(photo.name).count(),0);
  await chat.fill('B 的另一份要求');await page.goBack();await value(chat,'A 的草稿只属于 A');await asset(photo.name).waitFor();
  assert.equal(thread(),a);await page.goForward();await value(chat,'B 的另一份要求');assert.equal(thread(),b);
  assert.equal(await asset(photo.name).count(),0);
  await page.reload();await value(chat,'B 的另一份要求');
  await go('/agent-chat/'+a);await value(chat,'A 的草稿只属于 A');await asset(photo.name).waitFor();
  await passed('旧会话地址、新任务、后退、前进和刷新按会话恢复文字及附件');
  await start();await home.fill('首页创建一份独立任务');await page.getByLabel('开始创作',{exact:true}).click();
  await value(chat,'首页创建一份独立任务');assert.ok(thread()&&![a,b].includes(thread()));
  assert.equal(await asset(photo.name).count(),0);await go('/agent-chat?conversation='+a);await value(chat,'A 的草稿只属于 A');
  await passed('首页发起 Agent 任务不覆盖此前草稿');
  await page.getByRole('button',{name:'新建项目',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'创建项目'});
  const create=dialog.getByRole('button',{name:'创建项目'});
  assert.ok(await create.isDisabled());await dialog.getByLabel('项目名称').fill('蓝杯系列');await create.click();
  await page.getByRole('button',{name:'在 蓝杯系列 中新建聊天'}).click();
  await value(chat,'');const inProject=thread();assert.notEqual(a,inProject);
  await chat.fill('归档后仍可继续编辑');await page.reload();await value(chat,'归档后仍可继续编辑');
  await page.getByRole('button',{name:'管理项目 蓝杯系列'}).click();
  await page.getByLabel('项目名称',{exact:true}).fill('夏季系列');await page.locator('.cp-submit').click();
  await page.getByRole('button',{name:/蓝杯系列.*更多操作/}).click();
  await page.getByRole('menuitem',{name:'移动到'}).click();
  await page.getByRole('button',{name:'最近（移出项目）'}).click();
  await page.locator('.cs-projects > .cp-thread').waitFor();
  await page.getByRole('button',{name:/蓝杯系列.*更多操作/}).click();
  await page.getByRole('menuitem',{name:'移动到'}).click();
  await page.locator('.cp-options button').filter({hasText:'夏季系列'}).click();
  await page.locator('.cp-children .cp-thread').waitFor();
  await page.getByRole('button',{name:'管理项目 夏季系列'}).click();
  await page.getByRole('button',{name:'删除项目',exact:true}).click();
  await page.getByRole('button',{name:'确认删除'}).click();
  await page.locator('.cs-projects > .cp-thread').waitFor();
  await page.reload();await value(chat,'归档后仍可继续编辑');
  assert.equal(chatProjects(owner).length,0);assert.equal(store.list('conversations',owner).length,1);
  await passed('新建项目、项目内聊天、重命名、双向移动和删除分组后保留聊天');
  const openSkill=async id=>{
   const {name}=builtinSkills.find(skill=>skill.id===id);
   await go('/skills?view=market');
   await page.getByLabel('搜索技能',{exact:true}).fill(name);
   const action=text=>page.getByLabel('技能目录',{exact:true}).getByRole('button',{name:text+' '+name,exact:true});
   if(!readSkillLibrary(owner).installed.includes(id))await action('安装').click();
   await action('使用').click();
   await chat.waitFor();await page.locator('.cs-create-skill').waitFor();
   assert.equal(new URL(page.url()).searchParams.get('skill'),id);
   assert.ok(thread());assert.equal(await chat.inputValue(),'');
  };
  for(const [skill,button,mode] of [
   ['detail-set','进入制作工作区','detail'],['reverse-video','进入制作工作区','shots'],
   ['replicate-video','超越复刻','original'],['replicate-video','分镜复刻','shots']
  ]){
   await openSkill(skill);
   if(mode==='original')await page.locator('.cs-agent-skill-selection').screenshot({type:'jpeg',quality:90,path:join(dir,'methods.jpg')});
   const input=skill+' 保留杯身的青蓝色 '+mode;
   await chat.fill(input);await attach(photo);
   if(mode!=='detail')await attach(movie);
   await page.reload();await value(chat,input);await asset(photo.name).waitFor();
   await page.getByRole('button',{name:button,exact:true}).click();
   const depth=skill==='replicate-video';
   const chosen=await project(mode==='detail'?'/ecommerce-image-set':depth?'/depth-video-clone':'/hot-video-remix');
   const session=mode==='detail'?readDetailSet(owner,chosen):depth?publicDepthClone(readDepthClone(owner,chosen)):readAssist(owner,chosen);
   assert.equal(session.references.length,1);assert.equal(mode==='detail'?session.config.extra_instruction:session.config.extraInstruction,input);
   if(mode!=='detail'){
    if(depth){
     assert.equal(session.config.remixMethod,mode);
     assert.equal(session.sourceAsset.name,movie.name);
    }else{
     assert.equal(!!session.originalApproach,mode==='original');
     assert.equal(session.referenceVideo.fileName,movie.name);
    }
    assert.equal(new URL(page.url()).searchParams.get('mode'),mode);
   }
   await passed(skill+' '+mode+' Agent 刷新后带入原文件、要求与正确制作模式');
  }
  await openSkill('brand-logo');
  await chat.fill('提取杯子轮廓，简洁留白');await attach(photo);
  await page.getByLabel('加入品牌文字').check();
  const artwork=page.getByRole('button',{name:'进入图片设计',exact:true});
  await artwork.click();await page.getByText('请填写要呈现在标志上的品牌名称').waitFor();
  await page.getByLabel('品牌名称',{exact:true}).fill('蓝杯');
  await page.getByText('请填写要呈现在标志上的品牌名称').waitFor({state:'hidden'});
  await page.getByLabel('品牌行业',{exact:true}).fill('户外用品');
  await page.getByLabel('品牌配色',{exact:true}).fill('天蓝色');
  for(const width of [1280,1920,1440]){
   await page.setViewportSize({width,height:900});
   const selected=page.locator('.cs-agent-skill-selection');
   await selected.scrollIntoViewIfNeeded();
   assert.ok(await selected.evaluate(root=>{
    const r=root.getBoundingClientRect();
    return r.left>=0&&r.right<=innerWidth+1&&[...root.querySelectorAll('input,button')].every(n=>{
     const b=n.getBoundingClientRect();
     return b.left>=r.left-1&&b.right<=r.right+1&&b.width>0&&b.bottom<=innerHeight+1;
    });
   }),'品牌设计控件超出可见范围 '+width);
   await selected.screenshot({type:'jpeg',quality:90,path:join(dir,'brand-'+width+'.jpg')});
  }
  await artwork.click();await page.waitForURL(url=>url.pathname.endsWith('/image-generation'));
  const design=page.getByLabel('图片创作要求',{exact:true});await design.waitFor();await asset(photo.name).waitFor();
  const spec=await design.inputValue();
  for(const tag of ['文字只保留「蓝杯」','户外用品','天蓝色','提取杯子轮廓','纯白底'])assert.ok(spec.includes(tag),tag);
  await page.reload();await value(design,spec);await asset(photo.name).waitFor();
  const logoInput=await cancelQuote('image',1);
  assert.equal(logoInput.prompt,spec);assert.equal(logoInput.format,'PNG');assert.equal(logoInput.aspectRatio,'1:1');
  await passed('品牌设计校验文字标名称、行业和配色，恢复图稿后到模拟报价确认并取消');
  await openSkill('brand-logo');await chat.fill('新图形标');
  await artwork.click();await design.waitFor();assert.match(await design.inputValue(),/仅绘制图形标记/);
  assert.equal(await asset(photo.name).count(),0);
  await passed('纯文字制作图形标，不携带上一个项目的图片');
  const icon=await cancelQuote('image',0);assert.match(icon.prompt,/仅绘制图形/);
  await go('/toolbox/video-generation?mode=direct');
  const videoInput=page.getByLabel('视频创作要求',{exact:true});
  const short='向上班族展示天蓝色随行杯，镜头慢慢拉近。';
  await videoInput.fill(short);
  const script=await cancelQuote('video',0);assert.ok(script.prompt.includes(short)&&script.duration>0);
  await passed('一句话视频生成构造完整输入，模拟报价确认后取消');
  await page.reload();await videoInput.fill('');await attach(photo);
  const product=await cancelQuote('video',1);assert.ok(!product.prompt.includes(short)&&product.duration>0);
  await passed('仅商品图视频生成构造默认提示和参考图，模拟报价确认后取消');
  report.mockQuoteCancellations=confirmations.length;
  assert.equal(report.paidRequests,0);assert.deepEqual(report.unexpected,[]);assert.deepEqual(report.errors,[]);
  assert.equal(store.list('jobs',owner).length,0);
  console.log('PASS',report.passed.length,'frames',report.frames);
 }finally{
  await save();console.log(dir,JSON.stringify({errors:report.errors,unexpected:report.unexpected}));
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();
 }
}
