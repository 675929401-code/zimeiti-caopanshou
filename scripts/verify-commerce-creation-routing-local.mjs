// Only synthetic files, local reads and explicitly intercepted browser fixtures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
const previewURL='/api/commerce/models';
export async function main(args){
  const root=path.resolve(args.find(v=>v.startsWith('--samples='))?.slice(10)||'');
  assert.ok(root.startsWith(path.resolve('.codex-evidence')+path.sep));
  assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
  const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  assert.ok(token&&user.id);
  const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
  const build=fs.readFileSync('.next/BUILD_ID','utf8').trim();
  assert.ok(build&&build===version.buildId);
  const dir=path.resolve('.codex-evidence','creation-routing-'+build);
  fs.mkdirSync(dir,{recursive:true});
  const report={build,source:version.sourceVersion,checks:[],failed:[],errors:[],blocked:[],reads:[],visual:[],passed:false};
  const save=()=>fs.writeFileSync(path.join(dir,'browser.json'),JSON.stringify(report,null,2));
  const withCup=args.includes('--cup');
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const sample=(file,mimeType)=>({name:file,mimeType,buffer:fs.readFileSync(path.join(root,file))});
  try{
    for(const mode of ['light','dark','pinned']){
      const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
      await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
      await ctx.addInitScript(({token,user,mode})=>{
        localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
        localStorage.setItem('user_theme_preference',mode==='dark'?'lattice':'soft-white');
        localStorage.setItem('user_theme_mode_preference',mode);
        localStorage.setItem('user_theme_preference_expires_at',new Date(Date.now()+3600000).toISOString());
      },{token,user,mode:mode==='pinned'?'light':mode});
      const clip=sample(withCup?'保温杯-自制原片.mp4':'sample.mp4','video/mp4'),shot=sample('screen-0.png','image/png');
      const asset={id:crypto.randomUUID(),name:clip.name,url:'/qa-local-media.mp4',size:clip.buffer.length,type:clip.mimeType,createdAt:Date.now(),source:'upload'};
      let accept=false,ownerId='',draft,uploads=0,denied=false,blockedAttempts=0,script=false;
      let captureCuts=false,replaceCuts=false;
      const writingBrief='给这款保温杯写一个8秒带货脚本，参考这个视频的节奏，突出杯盖，不用生成视频。';
      const newBrief='参考这条9秒原片，帮我给保温杯做个八秒的新视频，第3秒切杯盖';
      // Hold the live chat catalog until the user has selected a writing task.
      // The delayed response is the real local model directory.
      let unlock;
      const gate=new Promise(resolve=>{unlock=resolve;});
      await ctx.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),api=url.pathname;
        if(url.origin!==base)return route.abort();
        const read=['GET','HEAD'].includes(req.method());
        if(mode==='light'&&read&&api===previewURL&&url.searchParams.get('kind')==='agent'){
          await Promise.race([gate,new Promise(resolve=>setTimeout(resolve,14000).unref())]);
          return route.continue();
        }
        if(read&&api===previewURL&&url.searchParams.has('routePreview')){
          const item={mode,images:Number(url.searchParams.get('referenceImages')),videos:Number(url.searchParams.get('sourceVideos')),
            audio:Number(url.searchParams.get('referenceAudios')),denied,fixture:mode==='pinned'||denied};
          report.reads.push(item);save();
          if(denied)return route.fulfill({status:403,json:{error:'权限已变化'}});
          if(mode==='pinned')return route.fulfill({json:{models:[{id:'other-deployment',displayName:'另一个模型',memberPrice:'1元/秒',generationReady:true}],configurationReady:true,
            defaultCompatibleModelId:'other-deployment',userSelectable:true,routeVersion:7,releaseVersion:42}});
          return route.continue();
        }
        if(mode==='pinned'&&api==='/api/commerce/studio/preferences'&&read){
          const empty={model:'',duration:'',quality:'',format:'',resolution:'',ratio:''};
          return route.fulfill({json:{preferences:{image:empty,video:{...empty,model:'pinned-demo'}}}});
        }
        if(api===asset.url)return route.fulfill({status:200,contentType:'video/mp4',body:clip.buffer});
        if(mode==='light'&&read&&api==='/api/commerce/edit-briefs'&&draft&&url.searchParams.get('id')===draft.id)
          return route.fulfill({json:{ownerId,draft:{...draft,assets:[asset]}}});
        if(mode==='light'&&read&&api==='/api/commerce/media-tool-drafts'&&url.searchParams.get('assetId')===asset.id)
          return route.fulfill({json:{ownerId,localAsset:asset}});
        if(read)return route.continue();
        if(mode==='light'&&accept&&api==='/api/commerce/assets'){
          uploads++;
          const bytes=req.postDataBuffer();
          if(bytes?.includes(clip.buffer)&&!bytes.includes(shot.buffer))return route.fulfill({json:{asset}});
        }
        if(mode==='light'&&accept&&api==='/api/commerce/edit-briefs'){
          const body=req.postDataJSON();
          if(body.ownerKey==='commerce-agent:owner:'+ownerId+':v2'){
            draft=body.draft;
            return route.fulfill({json:{ownerId,id:draft.id}});
          }
        }
        if(captureCuts&&api==='/api/commerce/media-tools'&&req.method()==='POST'){
          const input=req.postDataJSON();
          if(input.assetId===asset.id&&input.briefId===draft?.id&&input.action==='export-clips'){
            report.cuts={segments:input.segments,linked:true,intercepted:true};save();
            return route.fulfill({status:409,json:{error:'已拦截导出，使用隔离原片复核'}});
          }
        }
        if(script&&api==='/api/commerce/quotes'){
          const input=req.postDataJSON();
          report.scriptIntercepted=input.kind==='agent'&&input.purpose==='agent'&&!input.skillId&&!input.references?.length&&input.prompt.includes('杯盖');
          save();return route.fulfill({status:409,json:{error:'已隔离，未发送报价'}});
        }
        if(api==='/api/commerce/quotes'&&url.searchParams.get('estimate')==='1'){
          blockedAttempts++;
          return route.fulfill({status:409,json:{error:'隔离估算'}});
        }
        report.blocked.push(api);return route.abort();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(19000);
      p.on('pageerror',e=>report.errors.push({mode,step:report.step,kind:e.name}));
      p.on('dialog',async d=>{
        if(accept&&/^将 \d+ 条原片/.test(d.message())||/^有 \d+ 份只读/.test(d.message())||replaceCuts&&/^用要求中的时间段替换/.test(d.message()))await d.accept();
        else await d.dismiss();
      });
      const step=v=>{report.mode=mode;report.step=v;save();};
      const btn=name=>panel.getByRole('button',{name,exact:true});
      const text=p.getByLabel('Agent创作要求',{exact:true}).first();
      const panel=p.getByTestId('creation-route');
      const routeIs=async goal=>p.locator('[data-testid="creation-route"][data-goal="'+goal+'"]').waitFor();
      async function checkVisual(name){
        const geo=await panel.evaluate(el=>({mode:document.documentElement.dataset.mode,bg:getComputedStyle(el).backgroundColor,
          width:el.clientWidth,height:el.clientHeight,overflow:el.scrollWidth-el.clientWidth,
          screen:el.getBoundingClientRect().top>=0&&el.getBoundingClientRect().bottom<innerHeight+1,
          sizes:[...el.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>10)}));
        const contrast=await panel.evaluate(el=>{
          const primary=[...el.querySelectorAll('button')].find(b=>b.textContent.startsWith('带到'));
          if(!primary)return null;
          const style=getComputedStyle(primary);
          const L=rgb=>rgb.match(/\d+/g).slice(0,3).reduce((sum,v,i)=>{
            const c=Number(v)/255;
            return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
          },0);
          const color=style.webkitTextFillColor||style.color;
          const l1=L(color),l2=L(style.backgroundColor);
          return {color,bg:style.backgroundColor,ratio:(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05)};
        });
        report.visual.push({name,...geo,contrast});save();
        await panel.screenshot({path:path.join(dir,name+'.png'),animations:'disabled'});
        assert.ok(geo.overflow<=1&&geo.width>220&&geo.screen&&geo.sizes);
        assert.equal(geo.mode,mode==='dark'?'dark':'light');
        if(contrast)assert.ok(contrast.ratio>=4.5);
      }
      async function attach(files){
        await p.getByLabel('添加素材、专家、技能或连接器').click();
        const picker=p.waitForEvent('filechooser');
        await p.getByText('从本地上传',{exact:true}).click();
        await (await picker).setFiles(files);
        await p.getByTitle('移除 '+files[0].name,{exact:true}).waitFor();
      }
      try{
        step('对话工作区');
        await p.goto(base+'/commerce/agent-chat?conversation='+crypto.randomUUID(),{waitUntil:'domcontentloaded'});
        await p.locator('.ca-rail-bottom [aria-label="账户菜单"]').waitFor();
        await text.waitFor();
        ownerId=await p.evaluate(async()=>{const r=await fetch('/api/commerce/session',{cache:'no-store'});return (await r.json()).user?.id;});
        assert.ok(ownerId);await p.waitForTimeout(480);
        const previousThread=new URL(p.url()).searchParams.get('conversation');
        if(mode==='dark')report.userModelSet=await p.evaluate(async()=>!!(await (await fetch('/api/commerce/studio/preferences',{cache:'no-store'})).json()).preferences.video.model);
        if(mode==='light'){
          step('选择交付内容');
          await text.fill('@');await btn('@原片剪辑').waitFor();
          assert.equal(await panel.getByRole('button').count(),5);
          const firstOption=btn('@只写脚本');
          await firstOption.focus();assert.equal(await firstOption.evaluate(el=>el===document.activeElement),true);
          assert.equal(await p.locator('.ca-conversation button.ca-send').count(),0);
          await checkVisual('command-list');
          await btn('@只写脚本').click();
          assert.equal(await text.inputValue(),'@只写脚本 ');
          await panel.getByText('本轮只写脚本，不创建图片或视频制作单。',{exact:true}).waitFor();
          await text.fill(writingBrief);
          await routeIs('script');assert.equal(await btn('带到视频').count(),0);
          const submit=p.locator('.ca-conversation button.ca-send');
          await panel.getByText(/正在读取对话模型与单价/).waitFor();
          assert.ok(await submit.isDisabled());
          await checkVisual('script-wait');
          unlock();
          await p.waitForFunction(()=>document.querySelector('.ca-conversation button.ca-send:enabled'));
          assert.equal(await text.inputValue(),writingBrief);
          report.checks.push('waiting for chat catalog keeps input and disables send');
          await checkVisual('script-light');
          step('纯脚本，报价前截停');
          script=true;const stopped=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/commerce/quotes');
          await text.press('Enter');await stopped;await p.waitForTimeout(430);
          assert.ok(report.scriptIntercepted);script=false;
          report.checks.push('script stays in chat, intercepted before quote');
          step('缺原片和不支持的改速');
          await text.fill('@原片剪辑 取前三秒');await panel.getByText('请添加要剪的原视频。').waitFor();
          await text.press('Enter');await p.waitForTimeout(260);
          assert.equal(uploads,0);
          await attach([clip,shot]);
          await p.locator('[data-chat-reference-use] input').first().check();
          await text.fill('保留原片，改成 0.6 倍速');
          await panel.getByText(/不支持改速/).waitFor();assert.equal(await p.getByRole('button',{name:'带到剪辑台',exact:true}).count(),0);
          await text.fill('帮我处理一下这个视频');await routeIs('clarify');await checkVisual('clarify-light');
          await btn('@原片剪辑').click();assert.equal(await text.inputValue(),'@原片剪辑 帮我处理一下这个视频');
          await text.fill('@视频混剪 保留先后顺序');await routeIs('mix');await btn('带到混剪台').waitFor();
          assert.equal(await panel.getAttribute('data-revision'),'1.0.0');
          await panel.getByText(/居中裁切/).waitFor();
          await text.fill(withCup?'@视频混剪 完整保留画面，输出横屏':'@视频混剪 完整保留画面');
          accept=true;
          await btn('带到混剪台').click();
          await p.getByText(withCup?/请把成片比例改为/:/混剪会裁掉部分画面/).first().waitFor();
          accept=false;
          assert.equal(uploads,0);assert.ok(!draft);
          report.checks.push('unsupported full frame stopped before upload');
          await text.fill('保留原片，剪掉开头两秒');await routeIs('edit');
          assert.equal(await panel.getAttribute('data-revision'),'1.0.1');
          await btn('带到剪辑台').waitFor();assert.equal(await p.getByRole('button',{name:'带到剪辑台',exact:true}).count(),1);
          await checkVisual('original-light');
          await btn('带到剪辑台').click();await p.waitForTimeout(270);
          assert.equal(uploads,0);assert.ok(!draft);
          report.checks.push('missing original, unsupported speed, ambiguous request, cancel before upload');
          step('隔离上传和草稿后进入剪辑台');
          accept=true;await btn('带到剪辑台').click();
          await p.locator('[data-media-tool="trim"]').waitFor();
          await p.getByLabel('切片要求',{exact:true}).waitFor();
          assert.equal(await p.getByLabel('切片要求',{exact:true}).inputValue(),'保留原片，剪掉开头两秒');
          assert.equal(uploads,1);assert.equal(draft.kind,'clips');assert.deepEqual(draft.sources,[asset.id]);
          assert.ok(!draft.music);assert.ok(new URL(p.url()).pathname.endsWith('/toolbox/video-editor'));
          await p.waitForFunction(()=>document.querySelector('[data-media-tool="trim"] .ca-utility-preview video[controls]')?.duration>7);
          const player=p.locator('[data-media-tool="trim"] .ca-utility-preview video[controls]');
          const played=await player.evaluate(async video=>{
            video.muted=true;await video.play();await new Promise(done=>setTimeout(done,460));video.pause();
            return video.currentTime>0&&video.videoWidth>0&&video.videoHeight>0;
          });
          assert.ok(played);
          report.clip={mockedUploadAndBrief:true,uploads,played,originalSeconds:await p.locator('[data-media-tool="trim"] .ca-utility-preview video[controls]').evaluate(v=>v.duration),
            screenshotExcluded:true,editor:'trim',actualExport:false};
          report.checks.push('original file and note arrive in clip editor, no model, no export');
          if(withCup){
            step('原片要求选段，不自动提交');
            const entry=p.getByLabel('切片要求',{exact:true});
            const suggestion=p.getByTestId('clip-brief-preview');
            const apply=suggestion.getByRole('button',{name:'填入时间线'});
            await apply.waitFor();assert.match(await suggestion.innerText(),/2–9 秒/);
            await apply.click();await suggestion.getByText(/已填入时间线/).waitFor();
            assert.equal(await p.getByLabel('开始时间（秒）',{exact:true}).inputValue(),'2');
            await entry.fill('保留原片，取 3–6 秒、9–12 秒');await p.getByText(/第 2 段时间无效/).waitFor();
            assert.equal(await apply.count(),0);
            await entry.fill('保留原片，取 6–9 秒、0–3 秒，保留原声');
            await apply.click();
            assert.equal(await p.getByRole('button',{name:'分别导出 1 条',exact:true}).count(),1);
            replaceCuts=true;await apply.click();
            await suggestion.getByText(/已填入时间线/).waitFor();
            const exportCuts=p.getByRole('button',{name:'分别导出 2 条',exact:true});
            await exportCuts.scrollIntoViewIfNeeded();
            const batch=p.getByRole('region',{name:'内容切片'});
            const overflow=await batch.evaluate(el=>el.scrollWidth-el.clientWidth);
            assert.ok(overflow<2);assert.equal(report.cuts,undefined);
            await batch.screenshot({path:path.join(dir,'ranges-light.png'),animations:'disabled'});
            captureCuts=true;
            const request=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/commerce/media-tools'&&r.method()==='POST');
            await exportCuts.click();await request;await p.getByText(/已拦截导出/).first().waitFor();
            captureCuts=false;
            assert.deepEqual(report.cuts.segments,[{start:6,end:9},{start:0,end:3}]);
            report.checks.push('preview, bounds, cancel, replace, preserve order, capture only');
          }
        }else{
          step('检查只读截图和参考视频');
          await text.fill(newBrief);
          await routeIs('reference');await panel.getByText(/请添加参考图/).waitFor();
          await attach([shot]);const mark=p.locator('[data-chat-reference-use] input').first();await mark.check();
          await panel.getByText(/请添加参考图/).waitFor();
          if(mode==='pinned')denied=true;
          const requested=()=>p.waitForResponse(r=>{const u=new URL(r.url());return u.pathname===previewURL&&u.searchParams.get('sourceVideos')==='1'&&u.searchParams.has('routePreview');});
          const response=requested();
          await attach([clip]);
          const res=await response;
          const query=new URL(res.url()).searchParams;
          assert.equal(query.get('duration'),'8');assert.equal(query.get('referenceImages'),'0');assert.equal(query.get('referenceAudios'),'0');
          if(mode==='pinned'){
            step('模拟权限变化与所选渠道缺失');
            await panel.getByText(/没有制作权限/).waitFor();
            assert.equal(await p.getByRole('button',{name:'带到视频',exact:true}).count(),0);
            denied=false;await btn('重新核对').click();
            await panel.getByText(/所选模型与这批素材或设置不匹配/).waitFor();
            await checkVisual('unavailable-choice');
            report.checks.push('permission denied, retry, no fallback');
          }else{
            assert.equal(res.status(),200);
            const data=await res.json();
            report.liveCatalog={readOnly:true,version:data.releaseVersion,revision:data.routeVersion,eligible:data.generationReadyCount,
              priceRows:data.models.filter(m=>m.generationReady&&m.memberPrice).length,configured:data.configurationReady};
            assert.ok(Number.isInteger(data.releaseVersion)&&Array.isArray(data.models));
            await btn('带到视频').waitFor();
            assert.equal(await p.getByRole('button',{name:'带到视频',exact:true}).count(),1);
            if(!report.userModelSet&&data.defaultCompatibleModelId&&data.configurationReady){
              const expected=data.models.find(m=>m.id===data.defaultCompatibleModelId);
              assert.ok(expected?.displayName&&expected?.memberPrice);
              const info=await panel.innerText();
              assert.ok(info.includes(expected.displayName)&&info.includes(expected.memberPrice));
              report.matchedCurrentDefault=true;
            }
            await checkVisual('new-video-dark');
            await text.fill('@参考拍新片 生成8秒的短片，目标时长15秒');
            await panel.getByText(/成片时长有不同说法/).waitFor();
            assert.equal(await btn('带到视频').count(),0);
            await text.fill(newBrief);await btn('带到视频').waitFor();
            report.checks.push('conflicting goals blocked, 9s source and 8s target distinguished');
            const other=await p.evaluate(async url=>(await fetch(url,{headers:{'x-commerce-owner-key':'another-account'},cache:'no-store'})).status,res.url());
            assert.equal(other,403);report.ownerMismatch=other;
            report.checks.push('live video catalog and counts, other owner denied');
          }
          step('带入视频草稿并刷新');
          await btn('带到视频').click();
          const videoText=p.getByLabel('视频创作要求',{exact:true});
          await videoText.waitFor();await p.locator('[aria-label="参考素材恢复"]').waitFor({state:'hidden'});
          const key='commerce-agent:owner:'+ownerId+':v2:video-editor-state';
          await p.waitForFunction(k=>{const d=JSON.parse(localStorage.getItem(k)||'null');return d?.creation?.keepVideoModel&&!d.pendingRecovery;},key);
          const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
          const original=await read();
          assert.equal(original.creation.thread,previousThread);
          assert.equal(original.creation.sources.length,2);
          assert.deepEqual(original.videoMaterials.map(m=>m.type),['video/mp4']);
          assert.equal(original.videoPrompt,newBrief);assert.equal(original.videoSettings.duration,8);
          if(mode==='pinned')assert.equal(original.modelId,'pinned-demo');
          await p.reload({waitUntil:'domcontentloaded'});await videoText.waitFor();
          await p.locator('[aria-label="参考素材恢复"]').waitFor({state:'hidden'});
          await p.waitForTimeout(1250);
          const restored=await read();assert.equal(restored.creation.id,original.creation.id);
          assert.equal(restored.modelId,original.modelId);
          if(mode==='pinned'){
            await p.getByText(/所选模型与当前素材或设置不匹配/).first().waitFor();
            assert.ok(await p.locator('.ca-generate-row button.ca-primary').first().isDisabled());
          }
          assert.equal(restored.videoSettings.duration,8);
          if(mode==='dark'){
            await videoText.fill('参考这条原片，拍一条十秒短片');
            await p.getByText(/要求中是 10 秒，视频设置为 8 秒/).first().waitFor();
            assert.ok(await p.locator('.ca-generate-row button.ca-primary').first().isDisabled());
            report.timing={catalogSeconds:Number(query.get('duration')),draftSeconds:original.videoSettings.duration,
              restoredSeconds:restored.videoSettings.duration,staleBlocked:true};
            report.checks.push('stale duration cannot proceed to estimate or generation');
          }
          await videoText.fill('保留原片，剪掉开头两秒');
          await p.getByText(/保留原画面需要使用剪辑工具/).first().waitFor();
          assert.ok(await p.locator('.ca-generate-row button.ca-primary').first().isDisabled());
          report.checks.push(mode+' video draft, same task after refresh, original edit blocked in generator');
        }
        assert.equal(blockedAttempts,0);
      }catch(e){
        report.failed.push({mode,step:report.step,kind:e.name,wait:e.name==='TimeoutError'?e.message.split('\n').find(t=>t.includes('waiting for'))?.slice(0,124):undefined,line:e.stack?.match(/routing-local.mjs:\d+/)?.[0],
          status:await p.evaluate(()=>({path:location.pathname,goal:document.querySelector('[data-testid="creation-route"]')?.dataset.goal,
            visibleButtons:[...document.querySelectorAll('[data-testid="creation-route"] button')].map(b=>b.textContent),
            clip:!!document.querySelector('[data-media-tool="trim"]'),video:!!document.querySelector('[aria-label="视频创作要求"]'),
            details:document.querySelector('[data-testid="creation-route"] [role="status"]')?.textContent?.slice(0,112)})).catch(()=>null)});
      }finally{unlock();save();await ctx.close();}
    }
    report.passed=!report.failed.length&&!report.errors.length&&!report.blocked.length;
    save();console.log(JSON.stringify({passed:report.passed,failed:report.failed,errors:report.errors,blocked:report.blocked,checks:report.checks}));
    assert.ok(report.passed);
  }finally{await browser.close();}
}
