// Use with-local-admin-session. Only these local synthetic fixtures may be
// submitted for temporary analysis. Block all other writes and off-site traffic.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const base='http://127.0.0.1:5000';
const reader='/api/commerce/studio/product-evidence';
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
  const dir=path.resolve('.codex-evidence','product-facts-'+build);
  fs.mkdirSync(dir,{recursive:true});
  const report={build,source:version.sourceVersion,checks:[],failed:[],errors:[],blocked:[],reads:[],visual:[],passed:false};
  const save=()=>fs.writeFileSync(path.join(dir,'browser.json'),JSON.stringify(report,null,2));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const sample=(file,mimeType)=>({name:file,mimeType,buffer:fs.readFileSync(path.join(root,file))});
  try{
    for(const mode of ['light','dark']){
      const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
      await ctx.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
      await ctx.addInitScript(({token,user,mode})=>{
        localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
        localStorage.setItem('user_theme_preference',mode==='light'?'soft-white':'lattice');
        localStorage.setItem('user_theme_mode_preference',mode);
        localStorage.setItem('user_theme_preference_expires_at',new Date(Date.now()+3600000).toISOString());
      },{token,user,mode});
      let guardQuote=false;
      await ctx.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==base)return route.abort();
        if(['GET','HEAD'].includes(req.method())||url.pathname===reader&&req.method()==='POST')return route.continue();
        if(guardQuote&&url.pathname==='/api/commerce/quotes'){
          const input=req.postDataJSON();
          report.preview={onlyApproved:input.prompt.includes('99元')&&!input.prompt.includes('129元')&&!input.prompt.includes('159元'),
            attachmentCount:input.references?.length,kind:input.kind,intercepted:true};
          save();return route.fulfill({status:409,json:{error:'隔离验收已停止提交'}});
        }
        report.blocked.push(url.pathname);return route.abort();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(16000);
      p.on('pageerror',e=>report.errors.push({mode,step:report.step,kind:e.name}));
      p.on('dialog',async dialog=>{if(/^有 \d+ 份只读/.test(dialog.message()))await dialog.accept();else await dialog.dismiss();});
      const step=v=>{report.mode=mode;report.step=v;save();};
      const btn=name=>p.getByRole('button',{name,exact:true});
      const text=p.getByLabel('Agent创作要求',{exact:true}).first();
      const panel=p.getByTestId('product-review');
      const open=async()=>{await p.getByTestId('fact-trigger').click();await panel.waitFor();};
      const close=async()=>{await btn('关闭弹窗').click();await panel.waitFor({state:'hidden'});};
      const waitEditor=async()=>{
        await p.locator('.ca-rail-bottom [aria-label="账户菜单"]').waitFor();
        await text.waitFor();
        await p.locator('[aria-label="参考素材恢复"]').waitFor({state:'hidden'});
        await p.waitForTimeout(450);
      };
      async function visual(name){
        const modal=p.getByRole('dialog',{name:'核对商品资料'});
        const geometry=await modal.evaluate(el=>({mode:document.documentElement.dataset.mode,
          dialogBackground:getComputedStyle(el).backgroundColor,
          headings:[...el.querySelectorAll('h2,h3')].map(node=>getComputedStyle(node).color),
          overflow:Math.max(el.scrollWidth-el.clientWidth,el.querySelector('.ca-modal-content').scrollWidth-el.querySelector('.ca-modal-content').clientWidth),
          panelHeight:el.clientHeight,footerVisible:el.querySelector('footer').getBoundingClientRect().bottom<=innerHeight+1}));
        report.visual.push({name,...geometry});
        await modal.screenshot({path:path.join(dir,name+'.png'),animations:'disabled'});
        assert.equal(geometry.mode,mode);
        if(mode==='dark'){
          assert.equal(geometry.dialogBackground,'rgb(36, 35, 48)');
          assert.ok(geometry.headings.length>=2&&geometry.headings.every(color=>color==='rgb(244, 242, 250)'));
        }
        assert.ok(geometry.panelHeight>180&&geometry.overflow<=1&&geometry.footerVisible);
      }
      async function attach(files){
        await p.getByLabel('添加素材、专家、技能或连接器').click();
        const picker=p.waitForEvent('filechooser');
        await p.getByText('从本地上传',{exact:true}).click();
        await (await picker).setFiles(files);
        await p.getByTitle('移除 '+files[0].name,{exact:true}).waitFor();
      }
      async function read(label){
        const pending=p.waitForResponse(r=>new URL(r.url()).pathname===reader,{timeout:180000});
        await btn(label).click();
        const response=await pending;
        const data=await response.json();
        report.reads.push({label,status:response.status(),lines:data.lines?.length,
          locations:data.lines?.filter(l=>l.box?.length===4).length,utterances:data.lines?.filter(l=>l.kind==='speech').length,
          sampled:new Set(data.lines?.filter(l=>l.kind==='frame').map(l=>l.start)).size});
        save();assert.equal(response.status(),200);
        await btn(label).waitFor({state:'visible'});
        await p.waitForFunction(()=>!document.querySelector('[data-testid="product-review"] fieldset')?.disabled);
        return data;
      }
      try{
        step('进入对话');
        await p.goto(base+'/commerce/agent-chat?conversation='+crypto.randomUUID(),{waitUntil:'domcontentloaded'});
        await waitEditor();
        if(mode==='light'){
          step('输入与脚本发送前核对');
          const initial='@只写脚本 给保温杯写15秒口播，3个镜头，售价159元，容量0.5L';
          await text.fill(initial);
          await text.press('Enter');
          await panel.waitFor();
          assert.ok(await btn('确认并写入').isDisabled());
          await close();
          assert.equal(await text.inputValue(),initial);
          step('价格截图和口播');
          await attach([sample('screen-0.png','image/png'),sample('speech.wav','audio/wav')]);
          const use=p.locator('[data-chat-reference-use] input');
          await use.nth(1).waitFor();await use.first().check();
          await open();
          const screenshot=await read('读取图片文字 1');
          assert.ok(screenshot.lines.some(l=>l.box?.length===4));
          step('识别录音');
          const audio=await read('转写录音 2');
          assert.ok(audio.lines.some(l=>l.kind==='speech'&&l.end>l.start));
          const price=panel.locator('[data-fact="price"]'),volume=panel.locator('[data-fact="volume"]');
          await price.getByText('有不同说法').waitFor();
          assert.equal(await price.getByRole('radio').count(),3);
          assert.equal(await volume.getByText('有不同说法').count(),0);
          await price.scrollIntoViewIfNeeded();
          await visual('light-conflict');
          step('核对待办恢复');
          await price.getByRole('radio',{name:/售价 99元/}).check();
          assert.ok(await btn('确认并写入').isDisabled());
          await close();
          await p.reload({waitUntil:'domcontentloaded'});await waitEditor();await open();
          assert.ok(await price.getByRole('radio',{name:/售价 99元/}).isChecked());
          await volume.getByRole('button',{name:'本次不写'}).click();
          await btn('确认并写入').click();
          await panel.waitFor({state:'hidden'});
          const approved=await text.inputValue();
          assert.match(approved,/售价：99元/);
          assert.doesNotMatch(approved,/159元|129元|500|0\.5L/);
          assert.ok(approved.includes('3个镜头')&&approved.startsWith('@只写脚本'));
          await p.reload({waitUntil:'domcontentloaded'});await waitEditor();
          assert.equal(await text.inputValue(),approved);
          assert.equal(await p.getByTestId('fact-trigger').getAttribute('data-ready'),'yes');
          report.checks.push('three sources and conflict','equivalent capacity','review resumed','omitted field','approved prompt restored');
          step('截停正式报价之前');
          guardQuote=true;await text.press('Enter');
          await p.waitForTimeout(1300);guardQuote=false;
          assert.ok(report.preview&&report.preview.onlyApproved&&report.preview.kind==='agent'&&report.preview.attachmentCount===0);
          step('更换证据使核对失效');
          await p.getByTitle('移除 speech.wav',{exact:true}).click();
          await p.locator('[data-testid="fact-trigger"][data-ready="no"]').waitFor();
          await text.press('Enter');await panel.waitFor();
          await panel.getByText(/原选择已失效/).waitFor();
          assert.equal(await price.getByRole('radio',{name:/售价 99元/}).count(),0);
          assert.ok(await btn('确认并写入').isDisabled());
          await close();
          report.checks.push('removed evidence blocks reuse');
          step('账号归属');
          const denied=await p.evaluate(async reader=>{
            const form=new FormData();form.append('assetId',crypto.randomUUID());
            const res=await fetch(reader,{method:'POST',headers:{'x-commerce-owner-key':'not-this-owner'},body:form});
            return res.status;
          },reader);
          assert.equal(denied,403);report.otherOwner=denied;
        }else{
          step('参考视频的画面与口播');
          await text.fill('@视频方案 展示保温杯的杯盖');
          await attach([sample('sample.mp4','video/mp4')]);
          await open();
          const media=await read('读取画面和语音 1');
          assert.equal(new Set(media.lines.filter(l=>l.kind==='frame').map(l=>l.start)).size,3);
          assert.ok(media.lines.some(l=>l.kind==='speech'));
          const price=panel.locator('[data-fact="price"]'),volume=panel.locator('[data-fact="volume"]');
          await price.getByText('有不同说法').waitFor();
          assert.equal(await price.getByRole('radio').count(),2);
          await price.getByText(/视频画面 0、3\.57、6\.426 秒/).waitFor();
          await price.getByRole('button',{name:'手动修正'}).click();
          await p.getByLabel('修正售价').fill('89元');
          await p.getByLabel('售价适用条件').fill('仅限周六');
          await volume.getByRole('radio').first().check();
          await price.scrollIntoViewIfNeeded();await visual('dark-correction');
          await btn('确认并写入').click();await panel.waitFor({state:'hidden'});
          const checked=await text.inputValue();
          assert.ok(checked.includes('89元（条件：仅限周六）')&&checked.includes('500毫升'));
          assert.doesNotMatch(checked,/99元|129元/);
          step('已核对资料转到视频');
          await btn('带到视频').click();
          const video=p.getByLabel('视频创作要求',{exact:true});
          await video.waitFor();assert.ok((await video.inputValue()).includes('仅限周六'));
          await p.locator('[aria-label="参考素材恢复"]').waitFor({state:'hidden'});
          await p.locator('[data-testid="fact-trigger"][data-ready="yes"]').waitFor();
          await btn('带回对话').click();await waitEditor();
          await open();
          assert.equal(await p.getByLabel('修正售价').inputValue(),'89元');
          assert.equal(await p.getByLabel('售价适用条件').inputValue(),'仅限周六');
          await close();
          report.checks.push('3 real frames, same reading grouped','speech time range','corrected amount and condition','media handoff');
          step('改拍摄要求后复核价格条件');
          const revision=(await text.inputValue())+'\n改成开箱介绍。';
          await text.fill(revision);
          await open();
          await panel.getByText(/原选择已失效/).waitFor();
          const reselect=price.getByRole('radio',{name:/售价 89元/});
          assert.equal(await reselect.isChecked(),false);
          await reselect.check();
          await volume.getByRole('radio').first().check();
          await btn('确认并写入').click();await panel.waitFor({state:'hidden'});
          const revised=await text.inputValue();
          assert.match(revised,/改成开箱介绍/);
          assert.equal(revised.match(/仅限周六/g)?.length,1);
          assert.match(revised,/售价：89元（条件：仅限周六）/);
          assert.doesNotMatch(revised,/99元|129元/);
          report.checks.push('price restriction survives creative edits');
        }
      }catch(e){
        report.failed.push({mode,step:report.step,kind:e.name,line:e.stack?.match(/facts-local.mjs:\d+/)?.[0],
          view:await p.evaluate(()=>({path:location.pathname,panel:!!document.querySelector('[data-testid="product-review"]'),
            fields:Array.from(document.querySelectorAll('[data-fact]')).map(el=>[el.dataset.fact,el.querySelectorAll('input[type=radio]').length]),
            error:document.querySelector('[data-testid="product-review"] [role="alert"]')?.textContent?.slice(0,90)})).catch(()=>null)});
      }finally{save();await ctx.close();}
    }
    report.passed=!report.errors.length&&!report.failed.length&&!report.blocked.length;
    save();
    console.log(JSON.stringify({passed:report.passed,checks:report.checks,failed:report.failed,blocked:report.blocked,preview:report.preview}));
    assert.ok(report.passed);
  }finally{await browser.close();}
}
