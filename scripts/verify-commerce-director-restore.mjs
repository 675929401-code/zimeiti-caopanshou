// Verify the signed-in user's own completed script in an isolated browser.
// Never submit or quote a job. Load a draft with an intentionally different
// duration, then recover its original inputs through the normal application UI.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {chromium} from 'playwright'

const origin=process.env.LOCAL_NAV_ORIGIN
assert.equal(origin,'http://127.0.0.1:5000')
const actor=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user
const token=process.env.LOCAL_NAV_ADMIN_TOKEN
const subject=process.env.COMMERCE_RESTORE_PROMPT
assert.ok(actor&&token&&subject&&subject.length>8)
const root='.codex-evidence/commerce-3643a4b1'
const file=path=>root+'/original-'+path
const report={applicationAttempts:[],jobRequests:0,ready:false,applied:false,confirmed:false,errors:[]}
const api='/api/commerce/director-conversations'
const browser=await chromium.launch({channel:'chrome',headless:true})
const c=await browser.newContext({viewport:{width:1440,height:950},serviceWorkers:'block',reducedMotion:'reduce'})
const p=await c.newPage()
p.setDefaultTimeout(18000)
const get=async path=>{
 const response=await c.request.get(origin+path,{maxRedirects:0})
 assert.equal(response.status(),200,'Workspace read failed ('+response.status()+')')
 return response.json()
}
try{
 await c.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}])
 const session=await c.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token},maxRedirects:0})
 assert.equal(session.status(),200,'Local workspace session unavailable')
 const jobs=(await get('/api/commerce/jobs')).jobs
 const matches=jobs.filter(j=>j.status==='succeeded'&&j.input?.purpose==='director'&&j.input?.prompt?.trim().replace(/[。.]$/,'')===subject.replace(/[。.]$/,'')&&j.input.directorTurn?.settings?.sceneTask==='turn-proof')
 assert.equal(matches.length,1,'Need exactly one matching completed script belonging to this login')
 const job=matches[0],id=job.input.conversationId
 const page=(await get(api+'?id='+encodeURIComponent(id))).conversation
 const message=page.messages.find(m=>m.role==='assistant'&&m.id===page.latestScriptMessageId&&m.jobId===job.id)
 assert.ok(message?.business?.state==='ready')
 const s=message.settings,refs=message.references
 assert.equal(s.sceneTask,'turn-proof')
 report.ready=true
 report.duration=s.durationSeconds
 report.media=refs.map(r=>r.type)
 const draft={mode:'director',director:'brief:'+s.sceneTask,conversationId:id,prompt:'',videoPrompt:'',language:s.spokenLanguage,
   duration:s.durationSeconds===15?12:15,videoSettings:{duration:s.durationSeconds,generateAudio:s.generateAudio,aspectRatio:'9:16',resolution:'720p'},
   videoMaterials:refs.map(r=>({id:r.instanceId||r.id,serverId:r.id,name:r.name,type:r.type,slot:r.slot}))}
 await c.addInitScript(({actor,token})=>{
  localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(actor));sessionStorage.setItem('entered_app','1')
 },{actor,token})
 let application
 await c.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url())
   if(url.origin!==origin)return route.abort()
   if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue()
   if(url.pathname==='/api/commerce/jobs')report.jobRequests++
   if(req.method()!=='POST'||url.pathname!==api)return route.abort()
   const body=req.postDataJSON()
   if(body.action==='open')return route.continue()
   if(body.action!=='apply'||body.id!==id||body.messageId!==message.id||body.expectedScriptMessageId!==message.id||report.applicationAttempts.length>=2)return route.abort()
   const res=await route.fetch({maxRedirects:0}),result=await res.json()
   report.applicationAttempts.push({status:res.status(),code:result.code,duration:body.settings.durationSeconds,
     sameAssets:JSON.stringify(body.references.map(r=>[r.id,r.slot,r.sceneRole]))===JSON.stringify(refs.map(r=>[r.id,r.slot,r.sceneRole])),
     sameHandles:body.references.every((r,i)=>r.instanceId===refs[i]?.instanceId)})
   if(res.ok())application=result.application
   return route.fulfill({response:res})
 })
 p.on('pageerror',error=>report.errors.push(error.name))
 p.on('dialog',async d=>{
   if(d.type()==='confirm'&&d.message().includes('不会重新生成或扣费')&&!report.confirmed){report.confirmed=true;return d.accept()}
   await d.dismiss()
 })
 const url=origin+'/commerce/toolbox/video-generation?scene=turn-proof&mode=director'
 await p.goto(url,{waitUntil:'domcontentloaded'})
 await p.locator('.vs-welcome').waitFor()
 await p.waitForFunction(()=>Object.keys(localStorage).some(k=>k.endsWith(':video-editor-state')))
 await p.evaluate(draft=>{
   const keys=Object.keys(localStorage).filter(k=>k.endsWith(':video-editor-state'))
   if(keys.length!==1)throw Error('unexpected workspace count')
   localStorage.setItem(keys[0],JSON.stringify(draft))
 },draft)
 await p.reload({waitUntil:'domcontentloaded'})
 const panel=p.locator('.ca-director-conversation'),ready=panel.locator('article[data-business-state=ready]').last()
 await ready.waitFor({timeout:30000})
 assert.ok((await panel.getAttribute('data-conversation-id'))===id)
 await ready.getByRole('button',{name:'应用脚本，进入视频制作'}).click()
 const restore=p.getByRole('button',{name:'按原稿继续 · 不扣费'})
 await restore.waitFor()
 const notice=panel.locator('[role=alert]').last()
 await notice.screenshot({path:file('notice.jpg'),quality:93})
 assert.equal(report.applicationAttempts[0]?.code,'DIRECTOR_APPLICATION_CHANGED')
 assert.ok((await notice.innerText()).includes('时长'))
 await restore.click()
 const output=p.getByLabel('视频创作要求',{exact:true})
 await output.waitFor({timeout:25000})
 assert.ok(application?.jobId===job.id&&application.script===message.business.generationText)
 assert.ok(await output.inputValue()===application.script)
 assert.deepEqual(application.sourceReferences,refs)
 assert.equal(application.videoSettings.duration,s.durationSeconds)
 assert.equal(application.videoSettings.generateAudio,s.generateAudio)
 report.applied=true
 await p.waitForTimeout(800)
 report.draftPreserved=await p.evaluate(({id,time,count})=>{
   const key=Object.keys(localStorage).find(k=>k.endsWith(':video-editor-state'))
   const value=JSON.parse(localStorage.getItem(key))
   return value.directorApplication?.jobId===id&&value.videoSettings.duration===time&&value.videoMaterials?.length===count
 },{id:job.id,time:s.durationSeconds,count:refs.length})
 assert.ok(report.draftPreserved)
 assert.equal(report.jobRequests,0)
 assert.ok(report.confirmed)
 assert.deepEqual(report.errors,[])
 report.ok=true
}catch(e){
 report.failed=String(e.message||e).split('\n')[0].slice(0,135)
 await p.screenshot({path:file('inspection.jpg'),quality:70}).catch(()=>{})
 process.exitCode=1
}finally{
 fs.writeFileSync(file('restore.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));await browser.close()
}
