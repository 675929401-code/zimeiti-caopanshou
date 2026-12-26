// Local admin only. One optional, named business draft. No publish, model change, order or upload.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const origin=process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin,'http://127.0.0.1:5000');
const token=process.env.LOCAL_NAV_ADMIN_TOKEN,step=process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
assert.ok(token&&step&&user?.id);
const dir=path.resolve('.codex-evidence/commerce-role-admin');
fs.mkdirSync(dir,{recursive:true});
const record={build:JSON.parse(fs.readFileSync('public/version.json','utf8')).sourceVersion,errors:[],blocked:[],writes:0};
const output=()=>fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(record,null,2));
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block',reducedMotion:'reduce'});
const page=await context.newPage();
const roleName='门店试穿 · 反转短剧编导';
const capture=async name=>page.screenshot({path:path.join(dir,name+'.jpg'),quality:90});
const locator=page.getByTestId('commerce-roles');
const byName=(name,root=locator)=>root.getByRole('button',{name,exact:true});
const edit=process.argv.includes('--local-draft');
let accepted=false,mayWrite=false;
page.on('pageerror',error=>record.errors.push(error.name));
try{
 await context.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'},
 {name:'zimeiti_admin_step_up',value:step,url:origin,httpOnly:true,sameSite:'Strict'}]);
 await context.addInitScript(({token,user})=>{
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
 },{token,user});
 await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin)return route.abort();
   if(['GET','HEAD'].includes(req.method()))return route.continue();
   if(edit&&mayWrite&&!accepted&&url.pathname==='/api/admin/commerce/prompts'&&req.method()==='POST'){
     const body=req.postDataJSON();
     assert.equal(body.kind,'role');assert.equal(body.name,roleName);assert.equal(body.baseVersion,0);
     assert.deepEqual(body.definition.targets,['director.short-drama-reversal']);
     accepted=true;record.writes++;output();return route.continue();
   }
   record.blocked.push(url.pathname);return route.fulfill({status:403,body:'{}',contentType:'application/json'});
 });
 const overview=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/commerce',{timeout:30000});
 await page.goto(origin+'/admin?tab=workspace-models&project=commerce',{waitUntil:'domcontentloaded'});
 const response=await overview;
 record.http=response.status();assert.ok(response.ok());
 const data=await response.json();
 record.storage=data.storage.configuration;record.business=data.storage.businessData;
 record.entries=data.roleEntries?.length;record.cards=data.cards.length;record.live=data.current?.releaseVersion||null;
 const catalog=await (await context.request.get(origin+'/api/commerce/v1/director-catalog')).json();
 const typed=data.roleEntries.map(row=>({key:row.key,name:row.name,group:row.group,category:row.category,draftOnly:row.draftOnly,alternate:row.alternate}));
 const live=catalog.directors.map(d=>({key:d.key,name:d.name,category:d.category,default:!!d.default}));
 const keys=new Set(typed.map(r=>r.key));
 assert.equal(keys.size,typed.length);
 assert.ok(live.length>0&&live.every(row=>keys.has('director.'+row.key)));
 assert.ok(keys.has('scene.turn-proof')&&keys.has('director.short-drama-reversal')&&keys.has('image.default'));
 record.directors=live.length;
 record.groups=Object.fromEntries([...new Set(typed.map(r=>r.group))].map(g=>[g,typed.filter(r=>r.group===g).length]));
 fs.writeFileSync(path.join(dir,'runtime-entries.json'),JSON.stringify({typed,live},null,2));
 const existing=data.prompts.find(row=>row.name===roleName&&row.prompt_key.startsWith('role.'));
 const active=new Set(data.current?.manifest?.promptVersionIds||[]);
 const roles=data.prompts.filter(row=>row.prompt_key.startsWith('role.'));
 record.roleCount=roles.length;
 await locator.waitFor();
 await page.getByLabel('搜索入口或角色').fill('反转短剧');
 await locator.getByRole('button',{name:/反转短剧/}).first().click();
 assert.ok((await locator.innerText()).includes('director.short-drama-reversal'));
 await capture('entry');
 if(existing){
   assert.ok(await byName('编辑绑定角色').isVisible());
   await byName('编辑绑定角色').click();
   await locator.getByText('预览本角色追加的提示词').click();
   await locator.getByText('发布影响 · 1 个入口').scrollIntoViewIfNeeded();
   await capture('impact');
   await byName('返回列表').click();
 }
 if(!existing){
   await byName('按此入口创建角色').click();
   assert.equal(await locator.locator('textarea').count(),5);
   await locator.getByPlaceholder('例如，门店反转编导').fill(roleName);
   await locator.getByPlaceholder('选择或输入新分类').fill('剧情反转');
   await locator.getByLabel('职责与目标').fill('为服装门店策划能实拍的反转短剧。人物先遇到选购难题，观众随人物重新判断同一动作，结尾由顾客自己作决定。');
   await locator.getByLabel('经验与方法').fill('取一个已确认的衣物细节作伏笔。第一镜让人误解导购的用意，第二个动作加深误会。揭晓时用同一细节解释前面的动作，再让顾客亲手复核。每次只演一个顾虑，镜头换位保留衣物和手部状态。');
   await locator.getByLabel('知识与事实').fill('从商品图和已确认详情识别款式与规格。未展示的内衬、功能或尺码不推断。不把另一款的参数写进台词。只有行业介绍时用决策场景起稿，缺少关键事实再追问一项。');
   await locator.getByLabel('案例改写').fill('提炼顾客误会、导购动作和真相的关系，重写人物、场地、对白与实物证据。没有参考时用真实购物分歧原创，不移植其他行业功效。');
   await locator.getByLabel('交付标准').fill('首镜埋下可复查的线索，揭晓前不泄底，结尾不强卖。核对要求的时长、台词能否读完、分段接点和素材编号。修改某镜时保持其他镜头不变。');
   const filter=locator.getByLabel('搜索要绑定的卡片');
   await filter.fill('反转打脸');
   const choice=locator.getByRole('checkbox',{name:/反转打脸/}).first();
   await choice.check();assert.match(await locator.innerText(),/发布影响 · 2 个入口/);
   await choice.uncheck();await filter.fill('');assert.match(await locator.innerText(),/发布影响 · 1 个入口/);
   record.multi=true;
   await locator.getByText('预览本角色追加的提示词').click();
   await locator.getByText('发布影响 · 1 个入口').scrollIntoViewIfNeeded();
   await capture('impact');
   await page.evaluate(()=>window.scrollTo(0,270));await capture('editor');
   page.once('dialog',d=>d.dismiss());
   await byName('卡片中心',page).click();assert.equal(await locator.locator('textarea').count(),5);
   record.guard=true;
   mayWrite=edit&&['local','local-acceptance'].includes(record.storage)&&record.business==='local'&&roles.every(row=>!JSON.parse(row.content).targets.includes('director.short-drama-reversal'));
   if(mayWrite){
     const result=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/commerce/prompts'&&r.request().method()==='POST');
     await byName('保存角色草稿').click();
     const res=await result;record.saveHttp=res.status();
     if(!res.ok()){record.saveError=String((await res.json()).error||'').slice(0,100);throw Error('save rejected');}
     await locator.getByRole('status').waitFor();assert.equal(record.writes,1);
   }else page.once('dialog',d=>d.accept());
 }
 if(existing||mayWrite){
   const fresh=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/commerce');
   await page.reload({waitUntil:'domcontentloaded'});
   const read=await (await fresh).json();
   const saved=read.prompts.find(p=>p.name===roleName&&p.prompt_key.startsWith('role.'));
   assert.ok(saved&&!active.has(saved.id)&&saved.status==='draft');
   assert.deepEqual(JSON.parse(saved.content).targets,['director.short-drama-reversal']);
   assert.deepEqual(data.current,read.current);
   await locator.getByRole('button',{name:/角色库 \d+/}).click();
   await locator.getByLabel('筛选分类').selectOption('剧情反转');
   await locator.getByRole('button',{name:/门店试穿/}).click();
   await locator.getByText('编辑角色',{exact:true}).waitFor();
   assert.match(await locator.getByLabel('经验与方法').inputValue(),/亲手复核/);
   await capture('saved');
   record.verifiedDraft=true;record.releaseUnchanged=true;
 }
 await byName('发布与回滚',page.getByRole('navigation',{name:'带货管理分区'})).click();
 if(existing||mayWrite){
   const picker=page.locator('summary').filter({hasText:'角色与提示词'}).first();
   await picker.click();
   assert.equal(await page.getByRole('checkbox',{name:/角色 · 门店试穿/}).count(),1);
   record.candidatePicker=true;
 }
 await byName('卡片中心',page).click();
 await byName('新建卡片',page).click();
 await page.getByPlaceholder('前台分类，留空沿用模板').waitFor();
 record.cardForm=true;
 await byName('角色与绑定',page).click();
 await page.setViewportSize({width:1024,height:768});
 await locator.waitFor();
 record.overflow=await locator.evaluate(el=>el.scrollWidth-el.clientWidth);
 assert.ok(record.overflow<=1);assert.equal(record.errors.length,0);
 record.ok=true;
}catch(error){
 record.failure=String(error.message||error).split('\n')[0].slice(0,140);
 await capture('error').catch(()=>{});process.exitCode=1;
}finally{
 output();await browser.close();console.log(JSON.stringify(record));
}
