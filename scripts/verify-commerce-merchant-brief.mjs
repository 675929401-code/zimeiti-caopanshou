// Local-browser acceptance. A paid trial is opt-in, single order, capped at its
// initial quote. No video requests or remote navigation are allowed.
import fs from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
const origin=process.env.LOCAL_NAV_ORIGIN
assert.equal(origin,'http://127.0.0.1:5000')
const trial=process.env.COMMERCE_BRIEF_TRIAL||'preview'
assert.ok(['preview','submit','recover'].includes(trial))
const destination=process.env.COMMERCE_BRIEF_RUN
assert.match(destination||'',/^[a-f0-9]{8}$/)
const imageTrial=process.env.COMMERCE_TEST_INPUT==='screenshot'
const longTrial=process.env.COMMERCE_TEST_INPUT==='longform'
const root=join('.codex-evidence',(longTrial?'commerce-longform-':imageTrial?'commerce-screenshot-':'commerce-brief-')+destination)
fs.mkdirSync(root,{recursive:true})
const path=f=>join(root,f),read=f=>JSON.parse(fs.readFileSync(path(f),'utf8'))
const output=(f,x,flag='w')=>fs.writeFileSync(path(f),JSON.stringify(x,null,2),{flag})
const marker='submission.json'
if(trial!=='recover')assert.ok(!fs.existsSync(path(marker)),'inspect the existing order instead')
const prompt=longTrial?'我做通勤外套，有可调袖口、拉链内袋、可拆帽子，只用这些信息。借用一段 10 秒咖啡店的故事，顾客以为店员在推销，最后发现他是在帮顾客省钱。改写成店里试穿的反转短剧，让顾客主动决定要不要买。动作能实拍，开场有悬念，别念参数，不编价格或面料功效。':imageTrial?'我卖洗发水。请从这张商品详情截图读出系列名、货号、净含量和瓶口结构，放在素材说明里。只拍标题里的主款。参考一个服装店的故事，顾客看错另一款的尺码，导购指向这件衣服的标签才解开误会。借用这层误会，改写成洗发水的故事，别编功效，不要出现另一款实物。':'我开童装店，想拍一条家长给孩子挑外套的反转短剧。'
const api='/api/commerce/director-conversations'
const actor=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user
const token=process.env.LOCAL_NAV_ADMIN_TOKEN
assert.ok(actor&&token)
const browser=await chromium.launch({channel:'chrome',headless:true})
const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'})
const page=await context.newPage()
const result={trial,version:JSON.parse(fs.readFileSync('public/version.json','utf8')).sourceVersion,submitted:0,errors:[],blocked:[],prompt}
const snap=label=>page.screenshot({path:path((trial==='recover'?'recover-':'')+label+'.jpg'),quality:89})
const write=()=>output(trial+'.json',result)
let selected=trial==='recover'?read(marker).conversation:null,quoted,agreed=false,application,canPlan=false
const jobs='/api/commerce/jobs',card=imageTrial?'default-director':'short-drama-reversal'
let material,fixture,uploads=0
const matchesCard=settings=>settings?.skillKey===card&&(!imageTrial||settings.sceneTask==='turn-proof')
const last=()=>page.locator('article[data-business-state=ready],article[data-business-state=invalid],article[data-business-state=needs_input],article[data-status=failed],article[data-status=unknown]').last()
try{
 if(imageTrial&&trial!=='recover'){
   // Synthetic data, rendered locally. The expected values are never supplied in the prompt.
   await page.setViewportSize({width:1000,height:740})
   await page.setContent('<!doctype html><html lang="zh"><meta charset=utf-8><style>body{background:#faf7f1;color:#23382e;font:28px Microsoft YaHei,sans-serif;margin:58px}h1{font-size:54px}section{padding:16px 32px;background:white;border-radius:28px}div{border-bottom:1px solid #eee;line-height:83px}b{display:inline-block;width:280px;font-weight:400;color:#64665e}footer{margin-top:34px;font-size:23px}small{letter-spacing:3px;color:#726554}</style><small>商品详情　 / 　测试样张</small><h1>晨柚系列 · 洗发水</h1><section><div><b>商品货号</b>CY-37B</div><div><b>单瓶净含量</b>365 mL</div><div><b>瓶口结构</b>旋转解锁按压泵</div><div><b>包装规格</b>单瓶装</div></section><footer>另售晚橘系列，净含量 480 mL，不包含在本商品内。</footer></html>')
   await page.evaluate(()=>document.fonts.ready)
   fixture=await page.screenshot({path:path('detail.png')})
   await page.setViewportSize({width:1440,height:900})
 }
 await context.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}])
 await context.addInitScript(({token,actor})=>{
  localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(actor));sessionStorage.setItem('entered_app','1')
 },{token,actor})
 page.on('pageerror',error=>result.errors.push(error.name))
 await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),key=url.pathname
   if(url.origin!==origin)return route.abort()
   if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue()
   const reject=()=>{result.blocked.push(key);return route.abort()}
   if(req.method()!=='POST')return reject()
   if(imageTrial&&trial!=='recover'&&key==='/api/commerce/assets'&&!uploads&&req.postDataBuffer()?.includes(fixture)){
      uploads++
      const up=await route.fetch({maxRedirects:0})
      material=(await up.json()).asset?.id
      return route.fulfill({response:up})
   }
   if(longTrial&&application&&key==='/api/commerce/quotes'&&url.searchParams.get('estimate')==='1'){
     const input=req.postDataJSON()
     if(input.kind!=='video'||input.duration!==90||input.directorApplicationId!==application.id||input.prompt!==application.script)return reject()
     const res=await route.fetch({maxRedirects:0}),data=await res.json()
     result.estimate={http:res.status(),model:data.quote?.model?.displayName,segments:data.quote?.videoSegments,quantity:data.quote?.quantity,total:data.quote?.payableTotal,error:data.error}
     write()
     return route.fulfill({response:res})
   }
   if(![api,jobs].includes(key))return reject()
   const body=req.postDataJSON()
   if(key===api){
    if(!['open','prepare','quote','apply'].includes(body.action))return reject()
    if(body.action==='open'){
     if(matchesCard(body.settings)){
       if(trial!=='recover')selected=body.id
     }
    }else if(!selected||body.id!==selected||!Array.isArray(body.references)||!matchesCard(body.settings)||(imageTrial?(!material||body.references.length!==1||body.references[0].id!==material):body.references.length!==0))return reject()
    if(['prepare','quote'].includes(body.action)&&(!canPlan||body.message!==prompt||trial==='recover'||body.expectedScriptMessageId))return reject()
    if(body.action==='apply'&&(trial==='preview'||!result.ready))return reject()
    const res=await route.fetch({maxRedirects:0,timeout:45000}),value=await res.json()
    if(!res.ok())result.errors.push([body.action,res.status(),String(value.error||'').slice(0,130)])
    if(body.action==='prepare'){
      result.prepared=value.preparation?.stages
      result.plannedSegments=body.settings.scriptSegments
    }
    if(body.action==='quote'){
      const q=value.quote
      result.price=q?.payableTotal;result.held=!!q?.submissionHold
      const validTiming=!longTrial||body.settings.durationSeconds===90&&result.plannedSegments?.length>=3&&result.plannedSegments.reduce((sum,s)=>sum+s,0)===90&&JSON.stringify(body.settings.scriptSegments)===JSON.stringify(result.plannedSegments)
      if(validTiming&&res.status()===201&&q?.id&&q.inputFingerprint&&!q.submissionHold&&q.expiresAt>Date.now()&&Number.isFinite(q.payableTotal)&&q.payableTotal>=0&&q.payableTotal<=.30)
        quoted={...q,operation:body.operationId}
      write()
    }
    if(body.action==='apply')application=value.application
    return route.fulfill({response:res})
   }
   if(trial!=='submit'||!quoted||!agreed||result.submitted||quoted.expiresAt<=Date.now()||body.quoteId!==quoted.id||body.clientRequestId!==quoted.operation||body.inputFingerprint!==quoted.inputFingerprint)return reject()
   const receipt={submittedAt:new Date().toISOString(),quoteId:quoted.id,operation:'director',conversation:selected}
   output(marker,receipt,'wx')
   result.submitted++;write()
   const res=await route.fetch({maxRedirects:0,timeout:60000}),data=await res.json()
   if(data.job?.id)output('accepted.json',{...receipt,jobId:data.job.id})
   else {result.rejection={http:res.status(),code:data.code,message:String(data.error||'').slice(0,120)};write()}
   return route.fulfill({response:res})
 })
 page.on('dialog',async d=>{
   if(trial==='submit'&&d.type()==='confirm'&&!agreed&&quoted&&d.message().includes('本轮编导')&&d.message().includes('¥'+quoted.payableTotal.toFixed(4))){agreed=true;return d.accept()}
   result.cancelled=true;return d.dismiss()
 })
 await page.goto(origin+'/commerce/toolbox/video-generation?scene='+(imageTrial?'turn-proof':'twist-drama')+'&mode=director',{waitUntil:'domcontentloaded'})
 const panel=page.locator('.ca-director-conversation'),entry=page.getByLabel('编导聊天输入',{exact:true})
 page.setDefaultTimeout(18000)
 await entry.waitFor()
 await page.waitForFunction(()=>document.querySelector('.vs-welcome,article[data-message-id]'),null,{timeout:18000})
 if(trial==='recover'){
   assert.ok(selected&&read('accepted.json').conversation===selected)
   const response=await context.request.get(origin+api+'?id='+encodeURIComponent(selected),{maxRedirects:0})
   assert.equal(response.status(),200)
   const {conversation}=await response.json()
   const saved=conversation.messages.find(m=>m.id===conversation.latestScriptMessageId&&m.role==='assistant'&&m.jobId===read('accepted.json').jobId)
   assert.ok(saved?.business?.state==='ready'&&matchesCard(saved.settings))
   const s=saved.settings,refs=saved.references
   assert.equal(refs.length,imageTrial?1:0)
   material=refs[0]?.id
   const draft={mode:'director',director:s.sceneTask?'brief:'+s.sceneTask:s.skillKey,conversationId:selected,prompt:'',videoPrompt:'',language:s.spokenLanguage,
     duration:s.durationSeconds,videoSettings:{duration:s.durationSeconds,generateAudio:s.generateAudio,aspectRatio:'9:16',resolution:'720p'},
     videoMaterials:refs.map(r=>({id:r.instanceId||r.id,serverId:r.id,name:r.name,type:r.type,slot:r.slot}))}
   await page.waitForFunction(()=>Object.keys(localStorage).some(k=>k.endsWith(':video-editor-state')))
   await page.evaluate(draft=>{
     const keys=Object.keys(localStorage).filter(k=>k.endsWith(':video-editor-state'))
     if(keys.length!==1)throw Error('unexpected workspace count')
     localStorage.setItem(keys[0],JSON.stringify(draft))
   },draft)
   await page.reload({waitUntil:'domcontentloaded'})
   await last().waitFor({timeout:25000})
   result.recovered=true
 }
 assert.ok(selected);assert.equal(await panel.getAttribute('data-conversation-id'),selected)
 if(trial!=='recover'){
   assert.equal(await panel.locator('article[data-message-id]').count(),0)
   if(imageTrial){
     await panel.getByRole('button',{name:'添加图片',exact:true}).click()
     await page.locator('.ca-library-dialog input[type=file]').first().setInputFiles({name:'商品资料-测试页.png',mimeType:'image/png',buffer:fixture})
     await page.locator('.ca-library-confirm').click()
     await page.locator('.ca-library-dialog').waitFor({state:'hidden'})
     await page.waitForTimeout(700)
   }
   if(longTrial){
     await page.getByRole('button',{name:'配置脚本语言和视频时长'}).click()
     await page.getByRole('slider',{name:'脚本对应视频时长'}).press('End')
     await page.keyboard.press('Escape')
     assert.equal(await panel.locator('select[aria-label*="视频模型"],.ca-director-film-plan').count(),0)
     await panel.getByRole('button',{name:'退出编导'}).click()
     await page.getByTestId('commerce-video-settings-trigger').filter({hasText:'90s'}).waitFor()
     result.planText=await page.locator('.ca-production-summary').innerText({timeout:18000})
     result.plannedModel=await page.getByTestId('commerce-video-model-trigger').locator('strong').innerText()
     await page.locator('.ca-prompt-bottom').getByRole('button',{name:'超级编导'}).click()
     await panel.getByRole('button',{name:'配置脚本语言和视频时长'}).filter({hasText:'90s'}).waitFor()
   }
   await entry.fill(prompt);canPlan=true;await snap('start')
   await panel.locator('.cs-director-prepare button').first().click()
   await panel.locator('.cs-director-prepare [role=status]').waitFor()
   await panel.getByRole('button',{name:'发送编导消息',exact:true}).click({timeout:20000})
   if(trial==='preview'){
    await panel.locator('.ca-director-service-error').waitFor({timeout:20000})
    assert.ok(quoted&&result.cancelled);assert.equal(result.submitted,0)
   }else await last().or(panel.locator('.ca-director-service-error')).first().waitFor({timeout:longTrial?285000:160000})
 }
 if(trial!=='preview'){
   assert.ok(!result.rejection,JSON.stringify(result.rejection))
   await last().waitFor({timeout:60000})
   result.ready=(await last().getAttribute('data-business-state'))==='ready'
   const response=await page.request.get(origin+api+'?id='+selected)
   const messages=(await response.json()).conversation.messages
   const message=messages.at(-1),reply=message.business?.reply
   result.stage=message.business?.state||message.status
   if(!result.ready)result.reason=String(message.business?.error||message.error||message.business?.displayText||'').slice(0,220)
   write();await snap('reply')
   assert.ok(result.ready);assert.equal(reply.skillKey,card)
   const {script}=reply
   const shots=script.shots
   assert.ok(shots.length>1&&shots.every((s,i)=>s.start===(shots[i-1]?.end||0)&&s.end>s.start&&(imageTrial?s.referenceNumbers.every(n=>n===1):!s.referenceNumbers.length)))
   assert.equal(shots.at(-1).end,reply.durationSeconds)
   if(trial==='recover'){
     assert.equal(message.jobId,read('accepted.json').jobId)
     if(fs.existsSync(path('script.json')))assert.deepEqual(reply,read('script.json'))
   }else output('script.json',reply)
   assert.equal(script.materials.length,imageTrial?1:0)
   if(imageTrial){
     const observation=script.materials[0].observation.normalize('NFKC').replace(/\s/g,'')
     result.evidence={series:observation.includes('晨柚'),sku:/CY-37B/i.test(observation),capacity:/365ml/i.test(observation),pump:/按压泵/.test(observation),noOtherVisual:!/(480|四百八十|四八零)/.test(shots.map(s=>s.visual).join(' '))}
     assert.ok(Object.values(result.evidence).every(Boolean))
     result.otherSizeSpoken=shots.some(s=>/(480|四百八十|四八零)/.test(s.speech))
     if(trial==='recover'&&result.otherSizeSpoken){
       const note=panel.locator('.ca-spec-review')
       await note.waitFor({timeout:6000})
       const text=await note.innerText()
       assert.match(text,/第\s*1\s*镜/)
       assert.match(text,/四百八十毫升|480\s*m[lL]/)
       assert.match(text,/365\s*m[lL]/)
       await note.scrollIntoViewIfNeeded()
       await snap('review')
       const suggest=note.getByRole('button',{name:'填入改稿建议 · 不发送'})
       await entry.fill('现有未发出的指令')
       assert.equal(await suggest.count(),0)
       assert.equal(await entry.inputValue(),'现有未发出的指令')
       await entry.fill('')
       await suggest.click()
       assert.match(await entry.inputValue(),/^只改第1镜的台词/)
       assert.equal(result.submitted,0)
       await snap('edit')
       await entry.fill('')
       result.reviewVerified=true
     }
   }else assert.ok(!script.factLedger?.some(f=>f.source==='reference'))
   result.shots=shots.length;result.duration=reply.durationSeconds
   if(longTrial){
     assert.equal(reply.durationSeconds,90)
     const parts=message.settings.scriptSegments
     assert.equal(parts.reduce((sum,s)=>sum+s,0),90)
     result.plannedSegments=parts
     let end=0
     result.cuts=parts.slice(0,-1).map(s=>{end+=s;return {at:end,betweenShots:shots.some(shot=>shot.end===end),crossesDialogue:shots.some(shot=>shot.start<end&&shot.end>end&&!!shot.speech)}})
   }
   if(trial!=='recover')fs.writeFileSync(path(longTrial?'通勤外套90秒.txt':imageTrial?'洗发水详情识读.txt':'童装反转短剧.txt'),'\uFEFF'+message.business.displayText,'utf8')
   await panel.getByText('应用脚本，进入视频制作',{exact:true}).click()
   const outputField=page.getByLabel('视频创作要求',{exact:true})
   await outputField.waitFor({timeout:25000})
   assert.ok(application&&application.jobId===message.jobId)
   assert.equal(application.script,message.business.generationText)
   assert.equal(await outputField.inputValue(),application.script)
   await page.waitForTimeout(1100)
   result.applied=true
   if(longTrial){
     for(let i=0;i<50&&!result.estimate;i++)await page.waitForTimeout(300)
     assert.equal(result.estimate?.http,200)
     assert.deepEqual(result.estimate.segments,result.plannedSegments)
     if(result.plannedModel)assert.equal(result.estimate.model,result.plannedModel)
   }
   result.canGenerate=await page.locator('.ca-generate-row .ca-primary').isEnabled()
   await snap('applied')
 }
 if(trial==='recover')assert.equal(result.submitted,0)
 assert.equal(result.errors.length,0)
 result.ok=true
} catch(error){
 result.failed=String(error.message||error).split('\n')[0].slice(0,150)
 await snap(trial+'-failure').catch(()=>{})
 process.exitCode=1
}finally{write();console.log(result);await browser.close()}
