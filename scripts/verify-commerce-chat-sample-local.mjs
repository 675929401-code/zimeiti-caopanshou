// Checkout smoke tests for the local /commerce/agent-chat UI. One synthetic prompt
// per invocation. Never use real customer content or resubmit existing quotes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
const questions={
 'chat':'只整理想法，不要生成图片或视频。把黑杯换成白杯，保留木桌，给我两个机位的建议。',
 'titles':'给折叠伞的收纳演示写三个不同角度的短标题，纯标题，每行一个，不带序号，不附点评。不知道收起尺寸。',
 'douyin-stream':'我发的单条视频有播放8000、点赞300。请判断能否据此获得销量，最需要补哪两个数据，明天能做什么小实验？',
 'sheet-analysis':'订单表 A2:C4，表头为订单号、类型、金额，三行依次为 A01 收款 80、A01 收款 80、A01 退款 15。第二次收款是重复导入。请按订单去重后算净额，给出可直接复制的 Excel 公式。',
 'subtitle-translate':'将以下两条字幕译为英文，保留中英双语和原时间码。仅输出 SRT。\n1\n00:00:00,000 --> 00:00:02,000\n打开纸盒。\n\n2\n00:00:02,100 --> 00:00:04,000\n取出杯盖。',
 'site-design':'为虚构的纸艺店做一个可下载的离线预约 HTML 演示，只有日期、人数和确认按钮。选好后显示日期和人数，明确标为演示。禁止外链、联网、收集身份或实际预约。',
 'video-dub':'以下为配音台本，不生成音频。保留时长和两位说话者，给出可录制的分角色稿。0到3秒 小林：纸袋带了吗？3到7秒 老周：带了，停半秒，还有纸盒。',
 'voice-localize':'把对话本地化成自然英文，保留角色、时间、品牌和币种，交付可录音稿。0到4秒 安：North Cup 还有吗？4到7秒 冬：有，还是 CNY thirty。',
 'speech-correction':'给出配音文字修改清单。仅改第二次说错的货号。0到2秒 货号 K62。2到4秒 再说一遍 K26。第二处应为 K62。不要改其余内容。'
};
const base='http://127.0.0.1:5000',quotes='/api/commerce/quotes',jobs='/api/commerce/jobs';
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
export async function main(){
 assert.equal(process.env.LOCAL_NAV_ORIGIN,base);
 const key=process.env.COMMERCE_SAMPLE_KEY,id=key?.split('.')[1],token=process.env.LOCAL_NAV_ADMIN_TOKEN,user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
 assert.ok(user?.id&&token&&Object.hasOwn(questions,id)&&key==='agent.'+id);
 const ver=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
 assert.equal(ver.buildId,fs.readFileSync('.next/BUILD_ID','utf8').trim());
 const root=path.resolve('.codex-evidence','menu-'+ver.buildId);
 assert.ok(read(path.join(root,'fixtures.json')).rows.some(v=>v.key===key));
 assert.ok(read(path.join(root,'menu.json')).passed);
 const file=path.join(root,key+'.json'),live=process.env.COMMERCE_CHECKOUT==='one-agent-text';
 const prior=fs.existsSync(file)?read(file):null;
 if(live)assert.ok(!prior,'Already attempted. Read only.');
 const skill=id==='chat'?undefined:id,question=questions[id];
 const state=prior||{key,question,build:ver.buildId,thread:randomUUID(),stage:'open'};
 const save=()=>fs.writeFileSync(file,JSON.stringify(state,null,2));
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const c=await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:900},serviceWorkers:'block'});
   await c.addCookies([{name:'auth_token',value:token,url:base,httpOnly:true,sameSite:'Lax'}]);
   await c.addInitScript(({token,user})=>{
     localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
   },{token,user});
   const get=async url=>{const r=await c.request.get(base+url,{maxRedirects:0});assert.ok(r.ok());return r.json();};
   const p=await c.newPage();p.setDefaultTimeout(14000);
   let quote,seen=false,accepted=false,submitted=false,model;
   await c.route('**/*',async route=>{
     const r=route.request(),url=new URL(r.url());
     if(url.origin!==base)return route.abort();
     if(['GET','HEAD'].includes(r.method()))return route.continue();
     if(prior||r.method()!=='POST'||![quotes,jobs].includes(url.pathname)||url.search)return route.abort();
     const b=r.postDataJSON();
     if(url.pathname===quotes&&model&&!seen&&b.kind==='agent'&&b.purpose==='agent'&&b.skillId===skill&&b.prompt===question&&b.conversationId===state.thread&&!b.references?.length){
       seen=true;
       const response=await route.fetch({maxRetries:0,maxRedirects:0});quote=(await response.json()).quote;
       return route.fulfill({response});
     }
     if(url.pathname===jobs&&accepted&&live&&!submitted&&quote&&b.quoteId===quote.id&&b.inputFingerprint===quote.inputFingerprint&&b.clientRequestId===quote.checkout?.requestId){
       submitted=true;state.stage='submitted';save();return route.continue();
     }
     return route.abort();
   });
   p.on('dialog',async d=>{
     if(live&&!prior&&!accepted&&quote&&!quote.submissionHold&&quote.currency==='CNY'&&quote.expiresAt>Date.now()&&
        quote.model.displayName===model.name&&Number.isFinite(quote.payableTotal)&&quote.payableTotal>=0&&quote.payableTotal<=model.price&&
        d.type()==='confirm'&&d.message().startsWith('发送对话')&&d.message().includes('¥'+quote.payableTotal.toFixed(4))){
       Object.assign(state,{model:model.name,quote:quote.id,amount:quote.payableTotal,stage:'confirming'});
       fs.writeFileSync(file,JSON.stringify(state),{flag:'wx'});accepted=true;await d.accept();
     }else await d.dismiss();
   });
   await p.goto(base+'/commerce/agent-chat?conversation='+state.thread+(skill?'&skill='+skill:''),{waitUntil:'domcontentloaded'});
   if(!prior){
     const box=p.getByLabel('Agent创作要求',{exact:true}).first();await box.waitFor();
     const prices=await get('/api/commerce/models?kind=agent&operationId=agent.chat&referenceImages=0');
     state.choices=prices.models.filter(m=>m.generationReady&&m.modeCompatible&&(prices.userSelectable?m.selectionAvailable:m.id===prices.defaultCompatibleModelId))
       .map(m=>({name:m.displayName,price:Number(/^¥([\d.]+)\/次$/.exec(m.memberPrice)?.[1])})).sort((a,b)=>a.price-b.price);
     model=state.choices[0];assert.ok(model&&model.price<=.05&&state.choices.every(m=>Number.isFinite(m.price)));
     await box.fill(question);
     await p.locator('.ca-conversation button.ca-send:enabled').first().click();
     for(let i=0;i<100&&!submitted;i++){if(quote&&!live)break;await p.waitForTimeout(130);}
     console.log(JSON.stringify({key,seen,model:quote?.model?.displayName,price:quote?.payableTotal,submitted}));
     if(!live)return;assert.ok(submitted,'Check before retry');
   }
   for(let i=0;i<60;i++){
     await p.waitForTimeout(i?2700:1500);
     const job=(await get(jobs)).jobs.find(j=>j.configuration?.quoteId===state.quote);
     if(!job)continue;
     assert.ok(job.input?.kind==='agent'&&job.input.prompt===question&&job.input.skillId===skill);
     Object.assign(state,{job:job.id,status:job.status,billing:job.billing?.status,charge:job.billing?.amount});save();
     if(['failed','unknown','save_failed'].includes(job.status))throw Error('Review original');
     if(job.status!=='succeeded')continue;
     assert.ok(job.text?.trim());
     const same=(await get(jobs)).jobs.find(j=>j.id===job.id);assert.equal(same?.text,job.text);
     Object.assign(state,{stage:'complete',readback:true,text:job.text});save();
     console.log(JSON.stringify({key,status:job.status,billing:state.billing}));return;
   }
   throw Error('Wait for existing receipt');
 }finally{await browser.close();}
}
