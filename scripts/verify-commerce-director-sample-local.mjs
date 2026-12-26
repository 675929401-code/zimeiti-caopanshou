// Opt-in local checkout QA. Only the public composer creates a quote or job.
// One named fixture per checkout. An interrupted confirmation can ONLY be read back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';

const base='http://127.0.0.1:5000',director='/api/commerce/director-conversations',jobs='/api/commerce/jobs';
const check=(actual,expected)=>assert.ok(actual===expected,'Unexpected local acceptance state');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
export async function main(){
  check(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN,user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user?.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  check(version.buildId,fs.readFileSync('.next/BUILD_ID','utf8').trim());
  const root=path.resolve('.codex-evidence','menu-'+version.buildId);
  const menu=read(path.join(root,'menu.json')),brief=read(path.join('.codex-evidence','brief-'+version.buildId,'brief.json'));
  const tests=read(path.join(root,'fixtures.json'));
  assert.ok(menu.passed&&brief.passed&&tests.passed&&menu.build===version.buildId&&brief.build===version.buildId);
  const key=process.env.COMMERCE_SAMPLE_KEY;
  if(key?.startsWith('image.'))return imageSample(root,tests,token,user,key);
  const task=tests.mapped.find(row=>row.key===key);
  const spec=tests.rows.find(row=>row.key===key);
  assert.ok(task&&spec&&/^(director|scene)\.[a-z0-9-]+$/.test(key));
  const scene=key.startsWith('scene.')?key.slice(6):undefined;
  const skillKey=scene?'default-director':key.slice(9);
  const operationId='director.'+skillKey;
  let question=spec.question+'。请按当前编导写一版能直接拍的完整短片脚本，按所选时长分镜。可设计合理情境，不补写未提供的商品事实。';
  const briefId=process.env.COMMERCE_SAMPLE_BRIEF||'';
  const reversals=read(new URL('./fixtures/commerce-reversal-briefs.json',import.meta.url));
  const reversal=Object.hasOwn(reversals,briefId)?reversals[briefId]:null;
  assert.ok(reversal||['','spoken-cup-v1','spoken-transfer-v1','spoken-original-v1','spoken-revision-v1'].includes(briefId));
  const revision=briefId==='spoken-revision-v1';
  const paired=briefId==='spoken-cup-v1'||revision||!!reversal;
  const transfer=briefId==='spoken-transfer-v1';
  if(transfer){
    assert.equal(key,'director.ecommerce-spoken-selling');
    question='我开洗衣店，下午常有人来取深色外套。今天架上两件都是黑色，都有银色拉链，客人常说这就是我的。想用十五秒讲清取衣前怎么确认。我的手机固定在架子前，我一只手能动，只能拍衣服和手，没有其他人入镜。现场是店员核对顾客手上的取衣条和衣架上的编号，拍摄时不展示真实号码或姓名。说话日常一点，不用音乐，别谈价格、面料和清洗效果。给我能直接照着说、照着拍的口播脚本。';
  }
  if(reversal){
    assert.equal(key,reversal.key);
    assert.equal(task.name,reversal.name);
    assert.equal(task.route,scene);
    question=reversal.question;
  }else if(paired){
    assert.equal(key,'director.ecommerce-spoken-selling');
    question='我在社区开了家外带咖啡店，想拍一条15秒竖屏视频，给第一次来取餐的人看。午休时大家老是拿错杯，我想让顾客知道怎么认我们这批外带杯。能拍的就我一个人，一台手机和图里这只白纸杯，店里靠窗的浅色柜台，只有手出镜。图里那条细蓝线要保留。像平时跟顾客说话，别喊口号。不要加店名，不说价格、容量、防烫或环保。只写能直接照着拍的口播和镜头，不生成视频。';
  }
  const repeat=briefId==='spoken-original-v1';
  if(repeat)assert.equal(key,'director.ecommerce-spoken-selling');
  let source,expected=null;
  if(revision){
    source=read(path.join(root,key+'.json'));
    assert.ok(source.key===key&&source.briefId==='spoken-cup-v1'&&source.question===question);
    assert.ok(source.build===version.buildId&&source.stage==='complete'&&source.readback&&source.job&&source.business==='ready');
    assert.equal(source.reply.script.shots.length,4);
    question='只改第4镜店主的口播，台词正文逐字改成“拿之前，先问我这杯是不是你的。”。前3镜的所有内容、第4镜其他内容、台词说话人、时间轴和参考图都保持原样。不生成视频。';
  }
  const folder=path.join(root,transfer?'transfer':repeat?'original':revision?'revision':'');
  fs.mkdirSync(folder,{recursive:true});
  const file=path.join(folder,key+'.json');
  const prev=fs.existsSync(file)?read(file):null;
  if(prev&&briefId)assert.equal(prev.briefId,briefId);
  const live=process.env.COMMERCE_CHECKOUT==='one-director-script';
  if(live)assert.ok(!prev,'Prior attempt exists. Use readback.');
  const state=prev||{key,name:task.name,scene:task.route,question,build:version.buildId,stage:'open'};
  if(prev)question=prev.question;
  if(briefId)state.briefId=briefId;
  let assetId;
  const save=()=>fs.writeFileSync(file,JSON.stringify(state,null,2));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',serviceWorkers:'block'});
    await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
    await ctx.addInitScript(({token,user})=>{
      localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
    },{token,user});
    let eligible,quoted=false,accepted=false,submitted=false,quote;
    const p=await ctx.newPage();
    p.setDefaultTimeout(20000);
    const allowed=new Set();
    if(revision&&!prev){
      const readOnly=route=>{
        const req=route.request();
        return new URL(req.url()).origin===base&&['GET','HEAD'].includes(req.method())?route.continue():route.abort();
      };
      await p.route('**/*',readOnly);
      await p.goto(base+'/commerce',{waitUntil:'domcontentloaded'});
      await p.locator('.ca-rail [aria-label="账户菜单"]').first().waitFor();
      const res=await ctx.request.get(base+director+'?id='+encodeURIComponent(source.conversation),{maxRedirects:0});
      assert.ok(res.ok(),'Original revision read HTTP '+res.status());
      const {conversation:c}=await res.json();
      const first=c.messages.find(m=>m.role==='assistant'&&m.jobId===source.job);
      assert.ok(first&&first.id&&c.latestScriptMessageId===first.id&&!c.activeJobId&&c.messages.length===2);
      assert.deepEqual(first.business.reply.script,source.reply.script);
      const slot=await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('commerce-agent:owner:')&&k.endsWith(':v2:video-editor-state')));
      assert.equal(slot.length,1,'Require a single owner in the isolated authenticated profile');
      await p.goto('about:blank');
      await p.unroute('**/*',readOnly);
      expected=state.originalMessage=first.id;
      state.originalJob=source.job;
      allowed.add(source.conversation);
      // Fresh private browser profile. Simulate reopening only the named test draft.
      await p.addInitScript(({editorSlot,id,skillKey})=>{
        if(location.origin!=='http://127.0.0.1:5000')return;
        localStorage.setItem(editorSlot,
          JSON.stringify({mode:'director',director:skillKey,prompt:'',duration:15,language:'中文',conversationId:id,videoMaterials:[]}));
      },{editorSlot:slot[0],id:source.conversation,skillKey});
    }
    await ctx.route('**/*',async route=>{
      const r=route.request(),u=new URL(r.url()),api=u.pathname;
      if(u.origin!==base)return route.abort();
      if(['GET','HEAD'].includes(r.method()))return route.continue();
      if(r.method()!=='POST'||prev||![director,jobs].includes(api))return route.abort();
      const b=r.postDataJSON();
      if(api===director&&b.action==='open'&&!quoted){
        if(revision&&b.id!==source.conversation)return route.abort();
        allowed.add(b.id);return route.continue();
      }
      if(api===director&&b.action==='quote'&&!live)console.log(JSON.stringify({expected:skillKey,actual:b.settings?.skillKey,scene:b.settings?.sceneTask,authorized:allowed.has(b.id),unchanged:b.message===question,refs:b.references?.length,first:b.expectedScriptMessageId===null}));
      if(api===director&&b.action==='quote'&&eligible&&!quoted&&allowed.has(b.id)&&b.settings?.skillKey===skillKey&&b.settings.sceneTask===scene&&
        b.expectedScriptMessageId===expected&&b.message===question&&(!transfer||b.settings.durationSeconds===15)&&
        (!reversal||(b.settings.spokenLanguage==='中文'&&b.settings.generateAudio===true))&&
        (paired?b.settings.durationSeconds===15&&assetId&&b.references.length===1&&b.references[0].id===assetId:!b.references.length)){
        state.conversation=b.id;state.duration=b.settings.durationSeconds;
        quoted=true;
        const res=await route.fetch({maxRedirects:0,maxRetries:0});
        quote=(await res.json()).quote;
        state.quoteStatus=res.status();
        if(quote){
          state.quote=quote.id;state.amount=quote.payableTotal;state.model=quote.model.displayName;
        }
        return route.fulfill({response:res});
      }
      if(api===jobs&&live&&accepted&&!submitted&&quote&&b.quoteId===quote.id&&b.inputFingerprint===quote.inputFingerprint){
        submitted=true;state.stage='submitted';save();return route.continue();
      }
      return route.abort();
    });
    p.on('dialog',async d=>{
      const ok=live&&!prev&&!accepted&&quoted&&quote&&!quote.submissionHold&&quote.expiresAt>Date.now()&&
        quote.currency==='CNY'&&quote.model.displayName===eligible.name&&Number.isFinite(quote.payableTotal)&&quote.payableTotal>=0&&quote.payableTotal<=eligible.price&&
        d.type()==='confirm'&&d.message().includes('本轮编导将使用 '+eligible.name+'，应付 ¥'+quote.payableTotal.toFixed(4));
      if(!ok){await d.dismiss();return;}
      fs.writeFileSync(file,JSON.stringify({...state,stage:'confirming'}),{flag:'wx'});
      accepted=true;await d.accept();
    });
    const target=prev?'/commerce':'/commerce/toolbox/video-generation?mode=director'+(revision?'':'&scene='+encodeURIComponent(task.route));
    await p.goto(base+target,{waitUntil:'domcontentloaded'});
    await p.locator('.ca-rail [aria-label="账户菜单"]').first().waitFor();
    const get=async url=>{
      const r=await ctx.request.get(base+url,{maxRedirects:0});
      assert.ok(r.ok(),'Local readback '+r.status());return r.json();
    };
    if(!prev){
      const box=p.getByLabel('编导聊天输入');
      await box.waitFor();
      await p.locator('.ca-director-exit button:enabled').waitFor();
      await p.locator('.ca-director-conversation .vs-welcome,.ca-director-conversation article[data-message-id]').first().waitFor();
      assert.equal(await p.locator('.ca-director-exit .cb-trigger,.ca-director-film-plan').count(),0);
      if(paired){
        const folder=process.env.COMMERCE_REFERENCE_BUILD;
        assert.match(folder,/^[a-zA-Z0-9_-]+$/);
        const evidence=read(path.resolve('.codex-evidence','menu-'+folder,'image.white-background.json'));
        assert.equal(evidence.key,'image.white-background');
        assert.equal(evidence.status,'succeeded');
        const original=(await get(jobs)).jobs.find(j=>j.id===evidence.job&&j.configuration?.quoteId===evidence.quote);
        assert.equal(original?.assetIds.length,1);
        assetId=original.assetIds[0];assert.match(assetId,/^[a-zA-Z0-9_-]+$/);
        const raw=await ctx.request.get(base+'/api/commerce/assets/'+assetId,{maxRedirects:0});
        assert.ok(raw.ok(),'Reference read failed before quote, HTTP '+raw.status());
        state.referenceSha256=createHash('sha256').update(await raw.body()).digest('hex');
        assert.equal(state.referenceSha256,'af50044e3f4631a68ac2bb42385b67c91aeb750ad9ba2d2a9864319f141a4135');
        await p.locator('.ca-director-add[aria-label="添加图片"]').click();
        const library=p.locator('.ca-library-dialog');
        await library.locator('button.ca-library-card').filter({has:p.locator('img[src*="'+assetId+'"]')}).click();
        await library.locator('button.ca-library-confirm').click();
        await library.waitFor({state:'hidden'});
      }
      const price=await get('/api/commerce/models?kind=agent&operationId='+encodeURIComponent(operationId)+'&referenceImages='+(paired?1:0));
      const choices=price.models.filter(m=>m.generationReady&&m.modeCompatible&&(price.userSelectable?m.selectionAvailable:m.id===price.defaultCompatibleModelId));
      const amounts=choices.map(m=>({name:m.displayName,price:Number(/^¥([\d.]+)\/次$/.exec(m.memberPrice)?.[1])}));
      assert.ok(amounts.length&&amounts.every(i=>Number.isFinite(i.price)));
      eligible=amounts.sort((a,b)=>a.price-b.price)[0];
      assert.ok(eligible.price<=.25);
      state.choices=amounts;state.release=price.releaseVersion;
      await box.fill(question);
      if(key==='director.ecommerce-promotion-conversion'){
        await p.getByRole('button',{name:'核对商品资料',exact:true}).click();
        const facts=p.locator('[data-fact]');
        await facts.first().waitFor();
        const options=await facts.evaluateAll(els=>els.map(el=>[el.getAttribute('data-fact'),...Array.from(el.querySelectorAll('input[type=radio]'),r=>r.getAttribute('aria-label'))]));
        if(!live)console.log(JSON.stringify({options}));
        assert.deepEqual(options,[['quantity','数量 2件 来源 1'],['discount','优惠 满100减10 来源 1'],['price','售价 49元 来源 1']]);
        for(const group of await facts.all()){
          const radios=group.getByRole('radio');
          assert.equal(await radios.count(),1);await radios.first().check();
        }
        await p.getByRole('button',{name:'确认并写入',exact:true}).click();
        await p.locator('[data-testid=fact-trigger][data-ready=yes]').waitFor();
        const checked=await box.inputValue();
        assert.equal(checked,question.replace('两件满100减10，单件49，','')+'\n【本次核对的商品事实】\n数量：2件\n优惠：满100减10\n售价：49元（条件：单件）\n【核对结束】');
        state.originalQuestion=question;
        question=state.question=checked;
      }
      const button=p.getByRole('button',{name:'发送编导消息',exact:true});
      const quoteWait=p.waitForResponse(r=>new URL(r.url()).pathname===director&&r.request().method()==='POST'&&r.request().postDataJSON().action==='quote');
      await button.click();
      try{await quoteWait;}catch(err){
        const alert=p.locator('.ca-director-service-error');
        console.log(JSON.stringify({disabled:await button.isDisabled(),length:(await box.inputValue()).length,open:allowed.size,quoted,
          error:await alert.count()?(await alert.first().innerText()).slice(0,80):null}));
        throw err;
      }
      for(let i=0;i<60&&!submitted&&live&&quote;i++)await p.waitForTimeout(125);
      console.log(JSON.stringify({key,mode:live?'live':'quote',offer:state.amount,model:state.model,submitted,status:state.quoteStatus}));
      if(!live)return;
      assert.ok(submitted,'No valid single job submission observed');
    }
    if(state.stage==='complete'){console.log(key,'already retrieved');return;}
    for(let i=0;i<55;i++){
      await p.waitForTimeout(i<2?1600:3500);
      const {conversation:c}=await get(director+'?id='+encodeURIComponent(state.conversation));
      if(revision){
        const prior=c.messages.find(m=>m.id===state.originalMessage&&m.jobId===state.originalJob);
        assert.deepEqual(prior?.business?.reply?.script,source.reply.script);
      }
      const assistant=c.messages.find(m=>m.role==='assistant'&&(!revision||m.id!==state.originalMessage));
      if(!assistant)continue;
      state.job=assistant.jobId;state.status=assistant.status;save();
      if(['pending','streaming'].includes(assistant.status))continue;
      const {jobs:recent}=await get(jobs);
      const job=recent.find(j=>j.id===state.job);
      assert.ok(job&&job.configuration?.quoteId===state.quote);
      assert.ok(job.input?.prompt===question&&assistant.settings.skillKey===skillKey&&assistant.settings.sceneTask===scene);
      if(reversal){
        assert.equal(assistant.settings.spokenLanguage,'中文');
        assert.equal(assistant.settings.generateAudio,true);
      }
      if(state.briefId==='spoken-transfer-v1'){
        assert.equal(assistant.settings.durationSeconds,15);
        assert.equal(job.input.references?.length??0,0);
      }
      if(paired){
        assert.equal(assistant.settings.durationSeconds,15);
        assert.equal(job.input.references?.length,1);
        const file=await ctx.request.get(base+'/api/commerce/assets/'+encodeURIComponent(job.input.references[0].id),{maxRedirects:0});
        assert.ok(file.ok());
        assert.equal(createHash('sha256').update(await file.body()).digest('hex'),state.referenceSha256);
      }
      const refetch=await get(director+'?id='+encodeURIComponent(state.conversation));
      const same=refetch.conversation.messages.find(m=>m.id===assistant.id);
      assert.ok(same&&assistant.content===same.content);
      if(revision&&assistant.business?.state==='ready'){
        const shots=assistant.business.reply.script.shots,prior=source.reply.script.shots;
        const withoutSpeech=shot=>({...shot,speech:''});
        state.revisionChecks={
          previousPreserved:true,
          sameCount:shots.length===prior.length,
          firstThree:JSON.stringify(shots.slice(0,3))===JSON.stringify(prior.slice(0,3)),
          lastOthers:JSON.stringify(withoutSpeech(shots[3]))===JSON.stringify(withoutSpeech(prior[3])),
          spokenExactly:shots[3]?.speech===prior[3].speech?.replace(/：.*$/u,'：拿之前，先问我这杯是不是你的。'),
        };
      }
      Object.assign(state,{stage:'complete',readback:true,business:assistant.business?.state,reply:assistant.business?.reply,
        error:assistant.error||assistant.business?.error,package:job.configuration.promptPackage?.packageSha256,jobStatus:job.status,
        billing:job.billing?.status,charge:job.billing?.amount,refund:job.billing?.refundedAt});
      save();
      console.log(JSON.stringify({key,status:state.status,result:state.business,readback:true,shots:state.reply?.script?.shots.length,jobStatus:state.jobStatus}));
      return;
    }
    throw Error('Pending original job. Do not resubmit.');
  }finally{await browser.close();}
}
// A reference must come from this test suite's own synthetic, downloaded output.
// Do not accept paths supplied by the browser, the general media library or a user.
const imageCases={
  default:['窗边浅灰台面，侧面看到一只白色纸杯，杯身只有一条细蓝色横线，无品牌、无文字、无人、无其他道具。',{}],
  'test-model':['生成一位完全虚构的三十五岁成年东亚女模特，圆脸，黑色及肩直发，右耳一只小耳钉，藏蓝长袖衬衫、米色直筒裤、白色平底鞋，双手放松，站立全身照，纯灰背景，真实摄影，头脚完整，无字无标。',{}],
  'test-face':['完全虚构的四十岁成年东亚女性，短卷栗色头发，长脸，单人正面头像，浅灰背景，闭嘴自然微笑，深灰圆领长袖衫，写实自然光，无文字无标记。',{}],
  'test-shirt':['一件深红色长袖开衫，正面平铺白底，五颗圆形白色纽扣，素色无字无图案，无人无道具。',{}],
  'test-room':['空无一人的明亮木地板工作室，白墙，左侧高窗投下柔光，右侧一把木椅，中间留出站立空间。无文字无人像。',{}],
  'white-background':['保留原来单只白纸杯与一条蓝线，换成纯白商品底图，去掉窗户、台面和其余场景。',{product:'default'}],
  'image-refine':['只把杯身现有的蓝色细横线略微调深，位置与数量不变。保留原来的构图、纸杯、台面和窗户。',{product:'default'}],
  'character-sheet':['同一位成年模特，三幅全身正侧背和一幅正脸特写，保留原装束。',{model:'test-model'}],
  'face-turnaround':['保持成人参考脸与发型，出三张等大头肩视角，不增加其他人。',{face:'test-face'}],
  'change-face':['只将模特面部替换为指定人脸，保留原模特的姿势、造型、发型和服装。',{model:'test-model',face:'test-face'}],
  'face-fusion':['只生成一张全新的虚构成年女性头像。取第一张的脸形，结合第二张的眉眼，不能拼脸或画两个人。',{face1:'test-model',face2:'test-face'}],
  'change-cloth':['只将模特上衣换成这件开衫，原裤子、鞋子、姿态和脸保留。',{model:'test-model',cloth:'test-shirt'}],
  'product-use':['模特双手自然捧住杯身下部，露出唯一一条蓝线，不添加文字。',{model:'test-model',product:'default'}],
  'clothing-redesign':['只将开衫两侧袖口改成藏蓝，其他部分和纽扣全部保留。',{cloth:'test-shirt'}],
  'background-change':['人物站在工作室地板中央，人物衣服姿势不变，保留木椅和左侧窗光。',{model:'test-model',background:'test-room'}],
  'portrait-realism':['保持这位成年人的身份、发型和表情，细化真实肤质与发丝，不磨皮。',{model:'test-face'}]
};
async function imageSample(root,tests,token,user,key){
  const name=key.slice(6);
  assert.ok(Object.hasOwn(imageCases,name));
  const skill=name.startsWith('test-')?'default':name;
  const task=tests.mapped.find(r=>r.key===key);
  assert.ok(task||skill==='default');
  const [question,inputs]=imageCases[name];
  const refs=Object.entries(inputs);
  const file=path.join(root,key+'.json');
  const live=process.env.COMMERCE_CHECKOUT==='one-image';
  const prior=fs.existsSync(file)?read(file):null;
  if(live)assert.ok(!prior,'Prior image checkout exists');
  const state=prior||{key,question,inputs};
  const uploaded=new Map();
  let pendingUpload;
  const save=()=>fs.writeFileSync(file,JSON.stringify(state,null,2));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',serviceWorkers:'block'});
    await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
    await ctx.addInitScript(({token,user})=>{
      localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
    },{token,user});
    const p=await ctx.newPage();
    p.setDefaultTimeout(20000);
    let model,quote,submitted=false,accepted=false,requested=false;
    await ctx.route('**/*',async route=>{
      const r=route.request(),url=new URL(r.url());
      if(url.origin!==base)return route.abort();
      if(['GET','HEAD'].includes(r.method()))return route.continue();
      if(!prior&&live&&pendingUpload&&url.pathname==='/api/commerce/assets'&&r.method()==='POST'){
        const {slot,bytes}=pendingUpload;pendingUpload=null;
        if(!r.postDataBuffer()?.includes(bytes)){
          console.log(JSON.stringify({upload:'payload omitted',bytes:bytes.length,observed:r.postDataBuffer()?.length}));
          return route.abort();
        }
        const res=await route.fetch({maxRedirects:0,maxRetries:0});
        if(res.ok()){
          const body=await res.json();
          uploaded.set(slot,body.asset?.id);
          console.log(JSON.stringify({slot,uploaded:!!body.asset?.id}));
        }
        return route.fulfill({response:res});
      }
      if(prior||r.method()!=='POST'||!['/api/commerce/quotes',jobs].includes(url.pathname))return route.abort();
      const b=r.postDataJSON();
      if(url.pathname==='/api/commerce/quotes'&&!requested&&model&&b.kind==='image'&&b.prompt===question&&(b.skillId||'default')===skill&&
          b.modelId===model.id&&(b.references?.length??0)===refs.length&&refs.every(([slot])=>uploaded.get(slot)&&b.references.some(i=>i.slot===slot&&i.id===uploaded.get(slot)))&&(b.count??1)===1){
        requested=true;
        const res=await route.fetch({maxRedirects:0,maxRetries:0});
        quote=(await res.json()).quote;
        return route.fulfill({response:res});
      }
      if(url.pathname===jobs&&live&&quote&&accepted&&!submitted&&b.quoteId===quote.id&&b.inputFingerprint===quote.inputFingerprint){
        submitted=true;state.stage='submitted';save();
        return route.continue();
      }
      return route.abort();
    });
    p.on('dialog',async d=>{
      if(live&&!prior&&quote&&!accepted&&quote.currency==='CNY'&&!quote.submissionHold&&quote.expiresAt>Date.now()&&
          quote.model.displayName===model.displayName&&Number.isFinite(quote.payableTotal)&&quote.payableTotal>=0&&quote.payableTotal<=model.rate&&
          d.type()==='confirm'&&d.message().startsWith('生成图片')&&d.message().includes('¥'+quote.payableTotal.toFixed(4))){
        accepted=true;Object.assign(state,{model:model.displayName,quote:quote.id,amount:quote.payableTotal,stage:'confirming'});
        fs.writeFileSync(file,JSON.stringify(state),{flag:'wx'});await d.accept();
      }else await d.dismiss();
    });
    await p.goto(base+'/commerce/toolbox/image-generation'+(task?'?tool='+encodeURIComponent(task.route):''),{waitUntil:'domcontentloaded'});
    const box=p.getByLabel('图片创作要求',{exact:true});
    await box.waitFor();
    const get=async url=>{
      const r=await ctx.request.get(base+url,{maxRedirects:0});
      assert.ok(r.ok(),'Readback '+r.status());return r.json();
    };
    if(!prior){
      for(const [slot,source] of refs){
        assert.ok(live&&Object.hasOwn(imageCases,source));
        const v=process.env.COMMERCE_FIXTURE_BUILD||path.basename(root).slice(5);
        assert.match(v,/^[a-zA-Z0-9_-]+$/);
        const fixtureBuild=source==='default'?v:process.env.COMMERCE_REFERENCE_BUILD;
        if(fixtureBuild)assert.match(fixtureBuild,/^[a-zA-Z0-9_-]+$/);
        const folder=fixtureBuild?path.resolve('.codex-evidence','menu-'+fixtureBuild):root;
        const original=read(path.join(folder,'image.'+source+'.json'));
        assert.ok(original.stage==='complete'&&original.status==='succeeded'&&original.key==='image.'+source);
        const filename=fs.readdirSync(folder).find(x=>x.startsWith('image.'+source+'.')&&/\.(png|jpeg|webp)$/.test(x));
        const location=path.join(folder,filename);
        const bytes=fs.readFileSync(location);
        assert.equal(bytes.length,original.downloaded);
        pendingUpload={slot,bytes};
        await p.locator('.ca-slot[data-slot="'+slot+'"] button.ca-slot-upload').click();
        const picker=p.locator('.ca-library-dialog');
        const mimeType='image/'+path.extname(location).slice(1);
        await picker.locator('input[type=file]').setInputFiles({name:filename,mimeType,buffer:bytes});
        await picker.locator('button.ca-library-confirm').click();
        await picker.waitFor({state:'hidden'});
        assert.ok(uploaded.get(slot));
      }
      const {models}=await get('/api/commerce/models?kind=image&operationId=image.'+skill+'&referenceImages='+refs.length+'&resolution=1K');
      const choices=models.filter(m=>m.generationReady&&m.modeCompatible&&m.selectionAvailable)
        .map(m=>({...m,rate:Number(/^¥([\d.]+)\/张$/.exec(m.memberPrice)?.[1])})).sort((a,b)=>a.rate-b.rate);
      assert.ok(choices.length&&choices.every(c=>Number.isFinite(c.rate))&&choices[0].rate<=.1);
      state.offers=choices.map(m=>[m.displayName,m.rate]);
      model=choices[0];
      await p.getByLabel('选择图片模型',{exact:true}).click();
      await p.getByRole('button',{name:'选择模型 '+model.displayName,exact:true}).click();
      await box.fill(question);
      await p.getByRole('button',{name:/^立即生成图片/}).click();
      for(let i=0;i<150&&!submitted;i++){if(quote&&!live)break;await p.waitForTimeout(120);}
      console.log(JSON.stringify({mode:live?'live':'quote',requested,model:model.displayName,amount:quote?.payableTotal,submitted}));
      if(!live)return;
      assert.ok(submitted,'No image submission observed');
    }
    for(let i=0;i<50;i++){
      await p.waitForTimeout(i===0?1400:4000);
      const job=(await get(jobs)).jobs.find(j=>j.configuration?.quoteId===state.quote);
      if(!job)continue;
      assert.ok(job.input.kind==='image'&&job.input.prompt===question);
      Object.assign(state,{job:job.id,status:job.status,billing:job.billing?.status,charge:job.billing?.amount,package:job.configuration.promptPackage?.packageSha256});save();
      if(['failed','unknown','save_failed'].includes(job.status)){
        state.error=String(job.error||'').replace(/https?:\/\/\S+/g,'[url]').slice(0,150);save();
        console.log(JSON.stringify({status:job.status,error:state.error,billing:state.billing}));
        throw Error('Check original image receipt');
      }
      if(job.status!=='succeeded')continue;
      assert.equal(job.assetIds.length,1);
      const r=await ctx.request.get(base+'/api/commerce/assets/'+encodeURIComponent(job.assetIds[0])+'?download=1',{maxRedirects:0});
      assert.ok(r.ok()&&/^image\/(png|jpeg|webp)/.test(r.headers()['content-type']));
      const bytes=await r.body();
      const ext=r.headers()['content-type'].split('/')[1].split(';')[0];
      fs.writeFileSync(path.join(root,key+'.'+ext),bytes);
      state.downloaded=bytes.length;state.stage='complete';save();
      console.log(JSON.stringify({status:job.status,billing:state.billing,bytes:bytes.length}));return;
    }
    throw Error('Read original image task before continuing');
  }finally{await browser.close();}
}
