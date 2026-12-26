import assert from 'node:assert/strict';
import {insertReference,normalizeReferenceText,referenceProblem,referenceMentions,unmentionedReferences} from '../src/commerce/shared/director-reference-names';
import {matchingEditorDraft,sameDirectorNote,scriptHistory,scriptInsertion,syncScriptHistory} from '../src/commerce/components/commerce-agent/script-history';
import {bindDirectorPositions,referenceNames,remapReferenceText,videoReferencePlan} from '../src/commerce/shared/director-reference-names';

const people=['a','b','c'].map(id=>({id,slot:'character',type:'image/webp'}));
const images=['product','camp'].map(id=>({id,slot:'reference',type:'image/png'}));
const sound={id:'pulse',slot:'sound',type:'audio/wav'};
const refs=[...people,...images,sound],labels=referenceNames(refs);
const prose='参考1至3站在参考5前。参考4是商品，参考6只给节奏。';
const named='@角色1、@角色2、@角色3站在@图片2前。@图片1是商品，@声音1只给节奏。';
assert.equal(bindDirectorPositions(prose,labels),named);
assert.equal(bindDirectorPositions(named,labels),named);
const ordinary='参考4秒，参考2.5倍，参考1至3秒，参考2件，参考5元，参考1-3分钟，参考10，参考7至9';
assert.equal(bindDirectorPositions(ordinary,labels),ordinary);
const mix='阿川＠角色1催收摊，林姨角色2在图中。图片1是商品，@图片2是帐篷，＠角色1再次出现。';
assert.deepEqual(unmentionedReferences(mix,refs),['@角色3','@声音1']);
assert.deepEqual(Array.from(referenceMentions(mix),m=>[m.tag,mix.slice(m.index,m.end)]),[
  ['@角色1','＠角色1'],['@角色2','角色2'],['@图片1','图片1'],['@图片2','@图片2'],['@角色1','＠角色1'],
]);
assert.deepEqual(unmentionedReferences('图片1张，声音1条，角色1人，@角色10，【待补引用：角色2】',refs),labels);
assert.deepEqual(unmentionedReferences(named,refs),[]);
const section='## 素材与职责\n## 镜头 / 时间轴\n';
assert.equal(videoReferencePlan(refs,section+prose).prompt,section+'@图片1、@图片2、@图片3站在@图片5前。@图片4是商品，@音频1只给节奏。');
assert.equal(videoReferencePlan(refs,'参考1').prompt,'参考1');
const reordered=[...images,...people,sound];
assert.equal(remapReferenceText(section+prose,refs,reordered),section+named);
assert.equal(videoReferencePlan(reordered,section+named).prompt,section+'@图片3、@图片4、@图片5站在@图片2前。@图片1是商品，@音频1只给节奏。');
assert.match(remapReferenceText(section+prose,refs,[...people,images[1],sound]),/【待补引用：图片1】是商品/u);
function tagged(items:typeof refs){
  const names=referenceNames(items);
  return items.map((item,i)=>({id:item.id,tag:names[i]}));
}
const changed=[refs[1],refs[0],...refs.slice(2)];
const text='@角色1是小陈。＠角色2人物造型不变。@角色2拿@图片1，@声音1给节奏。';
const swapped='@角色2是小陈。@角色1人物造型不变。@角色1拿@图片1，@声音1给节奏。';
assert.equal(remapReferenceText(text,refs,changed),swapped);
assert.equal(normalizeReferenceText('图片1张，视频2秒，声音3条，角色2人。＠图片1'), '图片1张，视频2秒，声音3条，角色2人。@图片1');
assert.match(referenceProblem('＠角色5人物造型',labels),/找不到 @角色5/);
const first=scriptHistory(text,tagged(refs));
const edited=syncScriptHistory(first,text+'改字',tagged(refs));
edited.future.push(text+'重做');
const moved=syncScriptHistory(edited,swapped+'改字',tagged(changed));
assert.deepEqual(moved.past,[swapped]);
assert.deepEqual(moved.future,[swapped+'重做']);
assert.equal(moved.last,swapped+'改字');
assert.deepEqual(syncScriptHistory(first,swapped,tagged(changed)).past,[]);
const without=changed.slice(1);
const lost=remapReferenceText(moved.last,changed,without);
assert.equal(lost.split('【待补引用：角色1】').length,3);
assert.ok(referenceProblem(lost,referenceNames(without)));
assert.deepEqual(syncScriptHistory(moved,lost,tagged(without)).past,[]);
const twice=remapReferenceText(lost,without,without.slice(1));
assert.match(twice,/【待补引用：角色2】是小陈/);
const fixed=insertReference(lost,'@角色3');
assert.equal(fixed.split('@角色3').length,3);
assert.equal(referenceProblem(fixed,labels),'');
const other=changed.map((f,i)=>i===0?{...f,id:'someone-else'}:f);
assert.deepEqual(syncScriptHistory(moved,swapped,tagged(other)).future,[]);
const lines='第一行：@角色3 收起球拍。\r\n\r\n第二行：@图片2 只作背景。\r第三行';
const pasted=scriptInsertion('甲替换乙',1,3,lines,12000);
assert.ok(pasted);
assert.equal(pasted.text,'甲第一行：@角色3 收起球拍。\n\n第二行：@图片2 只作背景。\n第三行乙');
assert.equal(pasted.cursor,pasted.text.length-1);
assert.equal(scriptInsertion('原稿',0,2,'一\n二',2),null);
assert.deepEqual(scriptInsertion('甲乙',1,1,'\n',3),{text:'甲\n乙',cursor:2});
const note={
  kind:'video',helperMode:true,director:'dialogue-drama',helperConversationId:'source-turn',
  helperPrompt:'保留@图片1 的位置，@角色1 说完再看向帐篷。',prompt:'',materials:refs,
  scriptLanguage:'中文',scriptDuration:30,generateAudio:true,aspectRatio:'9:16',resolution:'720P',
  modelId:'suggestion-before',duration:10
};
const afterRefresh={...note,modelId:'suggestion-after',duration:15};
const copies=[{...afterRefresh,id:'13'},{...note,id:'12'},{...note,id:'11',helperPrompt:'另一句'}];
for(const id of ['12','13','12','11','removed','']){
  const picked=matchingEditorDraft(copies,id,draft=>sameDirectorNote(draft,note));
  assert.equal(picked?.id,id==='12'?'12':'13');
}
assert.equal(matchingEditorDraft(copies,'13',draft=>draft.helperPrompt==='另一句')?.id,'11');
assert.equal(matchingEditorDraft(copies,'12',()=>false),undefined);
assert.deepEqual(copies.map(item=>item.id),['13','12','11']);
assert.ok(sameDirectorNote(note,afterRefresh));
assert.ok(sameDirectorNote(note,{...afterRefresh,materials:refs.map(f=>({...f}))}));
for(const change of [
  {helperConversationId:'different'},{director:'different'},{helperPrompt:note.helperPrompt+' '},
  {scriptDuration:15},{scriptLanguage:'英文'},{generateAudio:false},{aspectRatio:'16:9'},{resolution:'1080P'},
  {materials:reordered},{materials:refs.slice(1)},{materials:[{...refs[0],serverId:'replacement'},...refs.slice(1)]},
  {materials:[{...refs[0],slot:'reference'},...refs.slice(1)]},{creation:{keepVideoModel:true}},
  {helperMode:false},{kind:'image'},{prompt:'已应用台词'},{directorApplication:{}},{assistApplication:{}},{scriptSourceJobId:'prior'}
])assert.equal(sameDirectorNote(note,{...afterRefresh,...change}),false,JSON.stringify(change));
console.log('PASS · 编导修改按对话、文本、素材顺序和设置区分，后台刷新推荐通道不会新增副本。');
console.log('PASS · 消息与附件引用一致、多行粘贴与选区保护、三人两图一声、跨类映射、调序后撤销与重做、重复补回与连续移除、同名替换、全角输入、数量与价格、历史稿。');
