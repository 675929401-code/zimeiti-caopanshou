import assert from 'node:assert/strict';
import {chatOutputMode} from '../src/commerce/shared/chat-materials';
import {composeFactBrief,collectFacts,conflicting,factCurrent,factInstruction,factLocation,factSnapshot,
  moveFactSheet,restoreFactSheet,reviewedResponse,reviewedStream,scanFacts,directorNeedsFactSource,directorTextNeedsReview,unsupportedClaims} from '../src/commerce/shared/product-facts';
import {beginCreation,readCreationTask,reviseCreation,projectCreation} from '../src/commerce/components/commerce-agent/creation-task';

const slots=[{key:'reference_2',kinds:['audio']}];
const replay='像这样，三个手指刚好放进去。\n参考1仅提供10个抽样帧，4个分镜，5个镜头。不要虚构商品数量。';
assert.deepEqual(scanFacts(replay),[]);
assert.equal(directorTextNeedsReview(replay),false);
assert.equal(collectFacts(factSnapshot(replay,[])).size,0);
for(const detail of ['3 个手指伸进去','三个手指。','提供 １０ 個抽样帧','八张关键帧','4个帧','6个采样帧','二十个取样帧']){
  assert.deepEqual(scanFacts(detail),[],detail);
}
const goods='3个杯子，10个装，买2个，售价19元，容量500ml，尺寸12cm。';
const real=scanFacts(replay+'\n'+goods);
assert.deepEqual(real.map(r=>r.normal),['3个','10个','2个','19元','500ml','120mm']);
assert.equal(conflicting(real.filter(r=>r.field==='quantity')),true);
assert.equal(directorTextNeedsReview(replay+goods),true);
for(const item of ['3个手指套','三个手指饼干','买3个手指玩偶','3个杯子','10个装','买2个']){
  assert.equal(scanFacts(item)[0]?.field,'quantity',item);
}

for(const restriction of ['不许加促销尾巴。','不要促销话术','别写促销文案，保持克制','不加促销口号！']){
  const brief='一青一红两条条纹厨房巾，一套交货，挂钩不送。'+restriction;
  assert.equal(directorTextNeedsReview(brief),false,brief);
  assert.equal(directorTextNeedsReview(brief+'，售价39元。'),true);
  assert.equal(directorTextNeedsReview(brief+'，买一送一。'),true);
}
assert.equal(directorTextNeedsReview('两条厨房巾，一套交货，促销。'),true);
const unitOffer='店内现款蓝杯一只30元，同款两只同一单自动合计50元。';
const pickupOffer='一只标价36元，线上下单选到店自提自动减6元。';
for(const brief of [
  unitOffer+'首镜只买一只，后来从桌外取第二只同款，两只一起结账。',
  unitOffer+'只结这一只，没用上的优惠不要提。',
  '单件49元，同款2件合计88元。','每瓶19.5元，三瓶共计50元。',
  pickupOffer,pickupOffer+'旧的再减3元券已经撤销，不得使用。'
])assert.equal(directorTextNeedsReview(brief),false,brief);
for(const brief of [
  '一只30元，同款一只50元。','一只30元，同款两套合计50元。',
  '一只30元，同款两只合计50元起。','一只30元，同款两只合计50元，限购两只。',
  unitOffer+'实际售价28元。',unitOffer+'内含两只。',unitOffer+'另有3只。',unitOffer+'库存2只。',
  pickupOffer+'旧的再减3元券还可用。',pickupOffer+'再减3元。',pickupOffer+'赠品两只。',
  '标价36元，自动减46元。','标价36元，会员价30元。','售价36元，售价30元。',
  '标价36元，不能自动减6元。',unitOffer+'另有买一送一。'
])assert.equal(directorTextNeedsReview(brief),true,brief);
assert.deepEqual(scanFacts(unitOffer).map(x=>x.value),['30元','2只','50元']);
assert.equal(directorTextNeedsReview('两条厨房巾，禁止促销价低于39元。'),true);
const fromRecording=(slot:string)=>directorNeedsFactSource({slot,type:'audio/wav'},slots,'facts-only','video-sound');
assert.equal(fromRecording('reference_2'),false);
assert.equal(fromRecording('video-sound'),false);
assert.equal(fromRecording('facts-only'),true);
assert.equal(fromRecording('source'),true);
assert.equal(directorTextNeedsReview('写一支30秒对话短剧，@声音1是4秒节奏参考，@图片1是书签。'),false);
assert.equal(directorTextNeedsReview('写一支30秒短剧，@声音1是节奏，商品售价49元。'),true);

for(const brief of ['我卖一块能把抽屉分成两格的活动隔板。顾客从来没用过。只给两个外星人带看的开场，各一句。','我卖一块活动隔板，给我两个不同的开场。','我卖一块手表，请写两个不同风格的结尾。']){
  assert.deepEqual(scanFacts(brief),[],brief);
  assert.equal(directorTextNeedsReview(brief),false,brief);
}
assert.equal(directorTextNeedsReview("请写30秒中文竖屏对话短剧，只拍服装工作室的一张桌子。@图片1是商品及道具示意图，唯一商品是左边绿色台灯，深色折臂、横底座，能手动调灯头朝向。右边从左到右是编号1、2、3的三块深色布样，属于道具，不能认成三款商品。@角色2是主角小夏，黑衬衫、头发盘起的设计师，负责转灯选样。@角色1是阿凯，浅米色上衣、短发的男同事，误以为她又要熬夜，准备帮她。@角色3是主管周姐，齐下巴短发、深色无袖上衣，来取选好的样。三人都要开口，女主只把灯头转向布样，选中2号交给周姐，最后用阿凯的动作收住误会。别加人，别写护眼或显色承诺，不要旁白、字幕和报价。请交代每份素材的用途，每镜写清引用、谁说话、谁动手和物品去向。"),false);
for(const brief of ['写一支30秒中文竖屏对话短剧，只拍阅读角。','帮我拍两支15s的竖版视频。','请制作三支二十秒的带货短片。']){
  assert.deepEqual(scanFacts(brief),[],brief);
  assert.equal(directorTextNeedsReview(brief),false,brief);
}
assert.deepEqual(scanFacts('写一支30秒广告，商品售价29元。').map(item=>item.field),['price']);
assert.ok(scanFacts('每盒内含三支，每支30ml').some(item=>item.field==='quantity'));
assert.ok(scanFacts('拍一支30ml的精华，售价89元。').some(item=>item.field==='volume'));
for(const price of ['售价三块','三块钱一块布样','只要一块钱','售价一块','卖一块一个','一块隔板售价9元，给我两个风格不同的开场']){
  assert.equal(directorTextNeedsReview(price),true,price);
  assert.ok(scanFacts(price).some(r=>r.field==='price'),price);
}
assert.deepEqual(scanFacts('活动隔板售价9元，给我两个风格不同的开场').map(r=>r.field),['price']);

for(const narrative of ['商品是一只平口厨房量勺，配一根独立直刮条','笔袋有两条独立弹力带','支架有两个角度槽','玄关浅盘有三个隔格']){
  assert.deepEqual(scanFacts(narrative),[],narrative);
}
for(const offer of ['套装内含两条独立弹力带','一盒共两支笔','赠送两条弹力带','数量为一只','两件减3元']){
  assert.ok(scanFacts(offer).some(f=>f.field==='quantity'),offer);
}
for(const story of ['槽里可以横放一支笔','桌上摆两双筷子','选择一块圆木片，拓一朵梅花','桌面只分两块','硬板上有四只长尾夹','原单本12元，本周六活动两本20元']){
  assert.equal(directorTextNeedsReview(story),false,story);
}
for(const offer of ['两件装','数量为三只','活动价39元，不与会员叠加','售价12元，售价20元','每盒三支笔','只要三块钱','原价一百元，现价五十元']){
  assert.equal(directorTextNeedsReview(offer),true,offer);
}
// A price shorthand at the end of a clause needs explicit merchant approval.
// Story actors and events do not become merchandise just because they have counts.
for(const story of ['两个人只想带一个包出门','重生时同一朵花只能救一次故乡','穿越后收齐两枚印章才开门',
  '三个人合开一家店','悬疑短剧，找到三把钥匙才解锁','同一只茶杯换角度拍','两个人一起选外套'])
  assert.deepEqual(scanFacts(story),[],story);
for(const [copy,n] of [['套装含两枚印章','2枚'],['三个人参果，售价19元','3个'],['买一朵花送一张卡','1朵'],
  ['穿越主题套装，内含两枚印章即可开启抽屉','2枚'],['门店只剩三件外套','3件'],['两个人共买三件外套','3件']])
  assert.ok(scanFacts(copy).some(r=>r.value===n),copy);
// Clothing in a shot is not a stock or bundle declaration.
for(const copy of ['我开洗衣店，下午常有人来取深色外套。今天架上两件都是黑色，都有银色拉链，客人常说这就是我的。想用十五秒讲清取衣前怎么确认。我的手机固定在架子前，我一只手能动，只能拍衣服和手，没有其他人入镜。现场是店员核对顾客手上的取衣条和衣架上的编号，拍摄时不展示真实号码或姓名。说话日常一点，不用音乐，别谈价格、面料和清洗效果。给我能直接照着说、照着拍的口播脚本。','衣架上挂着两件外套，镜头只拍袖口','寄存架上有3件同色大衣，找顾客自己的那件','镜头里两件都是深色外套，手指向左侧那件'])
  assert.deepEqual(scanFacts(copy),[],copy);
for(const copy of ['货架上两件都是黑色，每件49元','架上只剩两件外套','衣架上两件都是黑色，满100减10','挂架上有两件衬衫，买一送一','镜头里两件都是黑色外套，单件49元','店里两件外套共98元','拍摄时衣架上挂着两件衬衫，限量发售','取衣时架上两件都是黑色，满100减10'])
  assert.ok(scanFacts(copy).some(r=>r.field==='quantity'&&r.value==='2件'),copy);
assert.ok(scanFacts('库存两件都是黑色外套').some(r=>r.field==='stock'&&r.value==='2件'));
for(const unit of ['张','条','件','只','片','个']){
  const single=factSnapshot('单人拓印39元，含一'+unit+'，须预约。',[]);
  for(const [field,choices] of collectFacts(single))single.choices[field]={kind:'use',key:choices[0].key};
  const confirmed=composeFactBrief(single);
  assert.ok(confirmed.includes('数量：1'+unit),confirmed);
  assert.ok(confirmed.includes('售价：39元'));
  single.choices.quantity={kind:'correct',value:'一'+unit,condition:''};
  assert.ok(composeFactBrief(single).includes('数量：一'+unit));
  single.choices.quantity={kind:'correct',value:'1'+unit+'99元',condition:''};
  assert.throws(()=>composeFactBrief(single),/核对|只填写/);
}
assert.deepEqual(scanFacts('镜头里有一张宣纸，拍一只手折纸。'),[]);
const paperOrder='南门店，39 元单人拓印一次，含一张宣纸。提前一天预约，到店出示券码。';
const paper=factSnapshot(paperOrder,[]);
for(const [field,choices] of collectFacts(paper))paper.choices[field]={kind:'use',key:choices[0].key};
const withContext=composeFactBrief(paper);
assert.ok(withContext.startsWith(paperOrder+'\n'));
assert.ok(factInstruction(withContext));
assert.ok(unsupportedClaims(withContext,'套餐包含两张宣纸。').length);
paper.choices.quantity={kind:'omit'};
assert.doesNotMatch(composeFactBrief(paper),/一张宣纸|数量：1张/);
paper.choices.quantity={kind:'correct',value:'2张',condition:''};
assert.doesNotMatch(composeFactBrief(paper),/一张宣纸/);
const promoSheet=factSnapshot('两件满100减10，单件49，能用吗',[]);
for(const [field,options] of collectFacts(promoSheet))promoSheet.choices[field]={kind:'use',key:options[0].key};
const promo=composeFactBrief(promoSheet);
assert.match(promo,/售价：49元（条件：单件）/);
assert.doesNotMatch(promo.split('【')[0],/49/);
assert.match(factInstruction(promo),/小计98元.*未达到/);
assert.deepEqual(unsupportedClaims(promo,'单件49元，2件小计98元，不适用满100减10。'),[]);
for(const statement of ['小计88元','售价98元','单件98元','原价98元','2件小计99元','满100减10，到手价88元'])
  assert.ok(unsupportedClaims(promo,statement).length,statement);
for(const s of ['单件49克','单件49厘米','单件490ml','单件49折','单件49号','单件49.5kg','单件49秒','单件49%'])
  assert.ok(!scanFacts(s).some(r=>r.field==='price'),s);
assert.equal(scanFacts('单件49.5元')[0].value,'49.5元');
assert.doesNotMatch(factInstruction(promo.replace('2件','3件')),/小计98元/);
assert.doesNotMatch(factInstruction(promo.replace('单件','仅会员')),/小计98元/);
assert.ok(unsupportedClaims(promo.replace('单件','仅会员'),'2件小计98元').length);

for(const answer of ['每件49元，2件合计98元，未达100元门槛。','单价49元，买两件一共98元，离门槛还差2元。','单件49元，满100元减10元。','单件49元，2件小计为98元，未达到满100减10。','两件合起来98元，不到100元，不能减10元。'])
  assert.deepEqual(unsupportedClaims(promo,answer),[],answer);
for(const bad of ['2件价格98元','每件98元','另一款49元','会员价49元','售价100元','只要2元','直接减10元','小计是97元','满100减20','差1元','售价为10元'])
  assert.ok(unsupportedClaims(promo,bad).length,bad);
const refs=[
  {id:'screenshot',type:'image/png',slot:'facts-only',serverId:'exact-asset'},
  {id:'reference',type:'video/mp4',slot:'reference'},
  {id:'voice',type:'audio/wav',slot:'reference'}
];
const raw='@只写脚本 给保温杯写一条 15 秒口播，3个镜头，售价159元，容量0.5L。';
const sheet=factSnapshot(raw,refs);
sheet.reads.screenshot={sha256:'1'.repeat(64),lines:[
  {kind:'image',text:'售 价 1 29 元',box:[5,12,25,18]},
  {kind:'image',text:'容量 500 毫升',box:[1,32,30,45]}],warnings:[]};
sheet.reads.reference={sha256:'2'.repeat(64),lines:[
  {kind:'frame',start:3.6,text:'参考商家 售价 79 元'},
  {kind:'speech',start:6.5,end:8.7,text:'这是参考品牌的商品。'}],warnings:[]};
sheet.reads.voice={sha256:'3'.repeat(64),lines:[{kind:'speech',start:2,end:4.5,text:'售價九十九元'}],warnings:[]};
const groups=collectFacts(sheet),prices=groups.get('price')!,volumes=groups.get('volume')!;
assert.equal(groups.size,2);
assert.deepEqual(prices.map(p=>p.value),['159元','129元','79元','99元']);
assert.ok(conflicting(prices));
assert.ok(!conflicting(volumes));
assert.equal(volumes[0].normal,'500ml');
assert.deepEqual(prices.map(r=>r.source),[0,1,2,3]);
assert.match(factLocation(sheet.reads.voice.lines[0]),/2 秒至 4.5 秒/);
assert.match(factLocation(sheet.reads.screenshot.lines[0]),/5%/);
assert.equal(scanFacts('写3个镜头，2个方案，1条视频，送给一个朋友，@图片1，时长15秒，9:16。').length,0);
assert.equal(scanFacts('1公斤')[0].normal,scanFacts('1000克')[0].normal);
assert.equal(scanFacts('售价一百二十九元')[0].value,'129元');
assert.equal(scanFacts('原价199元')[0].field,'list');
assert.equal(scanFacts('限定99元起')[0].normal,'99元起');
assert.ok(conflicting(scanFacts('会员价99元，售价99元')));
assert.throws(()=>composeFactBrief(sheet),/请确认/);
sheet.choices.price={kind:'use',key:prices[3].key};
assert.throws(()=>composeFactBrief(sheet),/容量/);
sheet.choices.volume={kind:'omit'};
const approved=composeFactBrief(sheet);
assert.equal(chatOutputMode(approved),'script');
assert.match(approved,/售价：99元/);
assert.match(approved,/3个镜头/);
assert.deepEqual(unsupportedClaims(approved,replay),[]);
assert.deepEqual(unsupportedClaims(approved,goods).map(r=>r.normal),['3个','10个','2个','19元','500ml','120mm']);

assert.doesNotMatch(approved,/159元|129元|79元|500|0\.5L|参考商家|原价/);
assert.equal(unsupportedClaims(approved,'现在只要99元。').length,0);
assert.equal(unsupportedClaims(approved,'现在只要129元。').length,1);
assert.equal(unsupportedClaims(approved,'会员价99元。').length,1);
assert.equal(scanFacts('9'.repeat(20000)+'元').length,0);
assert.equal(unsupportedClaims(approved,'库存还有100件。').length,1);
assert.equal(unsupportedClaims(approved,'500mL。').length,1);
assert.ok(factInstruction(approved));
assert.ok(!factInstruction('普通问答'));
assert.equal(reviewedResponse(approved,'送给朋友。现价199元！欢迎光临。'),'送给朋友。【售价待商家核对，本句已隐藏】欢迎光临。');
assert.doesNotMatch(reviewedResponse(approved,'commerce-plan 129元'),/129元|commerce-plan/);
assert.equal(reviewedResponse('普通问答','报价129元。'),'报价129元。');
assert.equal(reviewedStream({purpose:'agent',prompt:approved},'先看外观。现在只要12'),'先看外观。');
assert.equal(reviewedStream({purpose:'agent',prompt:approved},'现在只要129元。').includes('129'),false);
assert.equal(reviewedStream({purpose:'agent',prompt:'普通'},'到手12'),'到手12');
const corrected=structuredClone(sheet);
corrected.choices.price={kind:'correct',value:'89元',condition:'仅限周六'};
const brief=composeFactBrief(corrected);
assert.match(brief,/89元（条件：仅限周六）/);
assert.equal(unsupportedClaims(brief,'仅限周六，售价89元。').length,0);
assert.equal(unsupportedClaims(brief,'售价89元。').length,1);
const edited=brief+'\n改成开箱介绍。';
const amended=factSnapshot(edited,refs,{...corrected,applied:brief});
assert.ok(factCurrent(amended,edited,refs));
const manual=collectFacts(amended).get('price')!.find(v=>v.value==='89元')!;
assert.equal(manual.condition,'仅限周六');
amended.choices={price:{kind:'use',key:manual.key},volume:{kind:'omit'}};
const approvedAgain=composeFactBrief(amended);
assert.match(approvedAgain,/改成开箱介绍/);
assert.equal(approvedAgain.match(/仅限周六/g)?.length,1);
assert.equal(unsupportedClaims(approvedAgain,'售价89元。').length,1);
assert.equal(unsupportedClaims(approvedAgain,'仅限周六，售价89元。').length,0);
amended.choices.price={kind:'omit'};
assert.doesNotMatch(composeFactBrief(amended),/89元|仅限周六|条件/);
const updated=factSnapshot(edited.replace('89元','79元'),refs,{...corrected,applied:brief});
assert.ok(collectFacts(updated).get('price')!.some(v=>v.source===0&&v.value==='79元'&&v.condition==='仅限周六'));
corrected.choices.price={kind:'correct',value:'89元，另加500克',condition:''};
assert.throws(()=>composeFactBrief(corrected));
corrected.choices.price={kind:'use',key:'imagined'};
assert.throws(()=>composeFactBrief(corrected));
sheet.applied=approved;
assert.equal(factCurrent(sheet,approved,refs),true);
assert.equal(factCurrent(sheet,approved+'改稿',refs),false);
assert.equal(factCurrent(sheet,approved,[...refs].reverse()),false);
assert.equal(factCurrent(sheet,approved,[{...refs[0],serverId:'another'},...refs.slice(1)]),false);
const changed=factSnapshot(approved,refs.slice(1),sheet);
assert.equal(changed.applied,undefined);
assert.deepEqual(changed.choices,{});
assert.ok(!changed.reads.screenshot&&changed.reads.voice);
assert.equal(changed.original,raw);
const removed=factSnapshot(approved+'\n请加一个镜头',refs.slice(0,2),sheet);
assert.ok(!collectFacts(removed).get('price')!.some(row=>row.value==='99元'));
const sameSources=factSnapshot(approved+'\n请加一个镜头',refs,sheet);
assert.deepEqual(collectFacts(sameSources).get('price')!.filter(row=>row.value==='99元').map(v=>v.source),[3]);
const moved=moveFactSheet(sheet,approved,refs,approved,[refs[1]])!;
assert.ok(factCurrent(moved,approved,[refs[1]]));
assert.ok(moved.reads.screenshot);
const projectedEdit=factSnapshot(approved+'改稿',[refs[1]],moved);
assert.ok(projectedEdit.reads.screenshot&&projectedEdit.reads.voice);
assert.ok(factCurrent(projectedEdit,approved+'改稿',[refs[1]]));
assert.equal(moveFactSheet(sheet,approved+'改稿',refs,approved,[refs[1]])?.applied,undefined);
const task={...beginCreation('account-a','agent',raw),facts:sheet};
const attached=reviseCreation(task,'agent',refs.map(m=>({...m,name:m.id})));
const projected=projectCreation(attached,'video');
assert.deepEqual(projected.materials.map(m=>m.id),['reference']);
assert.deepEqual(projectCreation(projected.task,'agent').materials.map(m=>m.id),refs.map(m=>m.id));
assert.throws(()=>projectCreation({...attached,facts:undefined},'video'),/勾选声音参考/);
const stored=readCreationTask(JSON.parse(JSON.stringify(task)),'account-a')!;
assert.equal(composeFactBrief(stored.facts!),approved);
assert.throws(()=>readCreationTask(task,'account-b'));
assert.throws(()=>restoreFactSheet({...sheet,refs:[{...refs[0],id:'__proto__'}]}));
assert.throws(()=>restoreFactSheet({...sheet,reads:{voice:{sha256:'',warnings:[],lines:[{text:'bad',kind:'frame',start:-2}]}}}));
assert.doesNotMatch(JSON.stringify(stored),/auth_token|blob:|signedUrl|quoteId/);
console.log(JSON.stringify({passed:true,priceSources:prices.length,volumeSources:volumes.length,providerCalls:0,
  checks:['numeric normalization','conflict','conditional offer','merchant correction','omitted field','source change','cross-account','review restore','partial reply','unsafe plan','no provider']}));
