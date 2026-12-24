import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {Children,createElement,isValidElement,type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {commerceSkills} from '../src/features/commerce-studio/member-skills';
import {matchesSkill} from '../src/features/commerce-studio/skill-market-navigation';
import {baselineHomeCatalog} from '../src/commerce/components/commerce-agent/use-home-catalog';
import {remixMethods,remixLessons} from '../src/commerce/components/commerce-agent/remix-start';
import {leavesMediaVisit} from '../src/features/commerce-studio/media-visit';

require.extensions['.css']=()=>{};
assert.equal(remixLessons.length,remixMethods.length);
remixMethods.forEach(([label],i)=>{
 const guide=remixLessons[i];
 assert.equal(guide[2][3],label);
 assert.equal(guide[3][0],'.ca-depth-spoken');
 assert.match(guide.at(-1)![2],/确认支付才提交/);
});
assert.match(remixLessons[1][2][2],/时间表/);
assert.match(remixLessons[2][2][2],/只换脸/);
assert.match(remixLessons[3][2][2],/换图或改时长/);
const {DepthTargetSummary}=require('../src/commerce/components/commerce-agent/depth-element-targets') as typeof import('../src/commerce/components/commerce-agent/depth-element-targets');
const {defaultDepthConfig}=require('../src/commerce/server/depth-video-clone-schema') as typeof import('../src/commerce/server/depth-video-clone-schema');
const person={id:'second',source:'短发主播',scope:'face' as const};
const swap={...defaultDepthConfig,elementMode:true,targets:[person]};
assert.match(renderToStaticMarkup(createElement(DepthTargetSummary,{config:swap,imageIds:['second']})),/无法保证与参考脸完全一致/);
assert.doesNotMatch(renderToStaticMarkup(createElement(DepthTargetSummary,{config:swap,imageIds:['another']})),/参考脸/);
const originalPlan={...defaultDepthConfig,remixMethod:'original' as const,analysis:{projectId:'p',jobId:'j',plan:'唯一版本的方案'}};
assert.equal(renderToStaticMarkup(createElement(DepthTargetSummary,{config:originalPlan,imageIds:[]})).split('唯一版本的方案').length,2);

function click(root:ReactNode,name:string){
 let action:(()=>void)|undefined;
 function visit(node:ReactNode){
  Children.forEach(node,el=>{
   if(!isValidElement<{children?:ReactNode;'aria-label'?:string;onClick?:()=>void}>(el))return;
   if(el.type==='button'&&el.props['aria-label']===name)action=el.props.onClick;
   visit(el.props.children);
  });
 }
 visit(root);
 assert.ok(action,name);action();
}

async function main(){
 const dual=commerceSkills.find(v=>v.id==='viral-breakdown')!;
 assert.equal(dual.name,'爆款视频复刻');
 assert.equal(dual.route,'/toolbox/hot-video-remix?mode=shots');
 assert.ok(['原片复刻包','创意投喂包','爆款视频复刻'].every(word=>matchesSkill(dual,word)));
 const {StudioHome,RemixChoiceDialog}=await import('../src/features/commerce-studio/home');
 const {StudioScenes}=await import('../src/features/commerce-studio/scenes');
 const {studioVideoMenu}=await import('../src/features/commerce-studio/scene-storyboards');
 const seed={key:'default-director',default:true,name:'默认编导',category:'默认',description:''};
 const groups=studioVideoMenu([seed,...[
   ['turn-product','自然流反转'],['turn-proof','自然流反转'],['turn-store','自然流反转'],
   ['period-deadpan-selling','搞笑编导'],['extra','自有栏目'],['ecommerce-spoken-selling','电商带货']
 ].map(([key,category])=>({key,category,name:key,description:''}))]);
 const keys=groups.map(x=>x.key);
 assert.ok(keys.indexOf('ecommerce-spoken-selling')<keys.indexOf('period-deadpan-selling'));
 assert.deepEqual(groups.filter(c=>c.category==='自然流反转').map(c=>c.key),['turn-store','turn-proof','comic-reveal','turn-product']);
 assert.ok(keys.indexOf('creative-remake')>keys.indexOf('source-replay'));
 assert.ok(keys.includes('extra'));
 const noop=()=>{};
 const catalog=baselineHomeCatalog();
 const [lead,...rest]=catalog.scenarios;
 assert.equal(lead.id,'replicate');
 const home=(scenarios:typeof catalog.scenarios)=>{
  const props={
  catalog:{...catalog,scenarios},images:[],prompt:'',ready:true,cashBalance:null,
  openRemix:noop,saveFailed:false,restoreError:'',retry:noop,missing:false,change:noop,chosen:null,
  chooseSkill:noop,upload:noop,manage:noop,connector:noop,loadLibrary:async()=>assert.fail('unexpected load'),
  attachments:null,hasAssets:false,attach:noop,pickRole:noop,submit:noop,mic:noop,listening:false,
  choose:noop,quick:noop,children:null,
  };
  return renderToStaticMarkup(createElement(StudioHome,props));
 };
 const baseline=home(catalog.scenarios);
 assert.match(baseline,/class="cs-lead".*?<b>爆款裂变<\/b><small>参考爆款视频，轻松裂变成多款爆款/u);
 const reordered=home([...rest,{...lead,name:'商品人像演绎'}]);
 assert.match(reordered,/cs-mini-grid.*?<b>商品人像演绎<\/b><small>参考爆款视频/u);
 for(const html of [baseline,reordered]){
  assert.doesNotMatch(html,/<b>视频复刻<\/b>/u);
  assert.equal(html.match(/class="cs-scene-media"/g)?.length,catalog.scenarios.length);
 }
 for(const embedded of [false,true])for(const image of [false,true]){
  const html=renderToStaticMarkup(createElement(StudioScenes,{
   embedded,image,imageSkills:[],cards:[{key:'default-director',name:'默认编导',category:'视频',description:'创作脚本'}],
   active:'',group:'',collapse:noop,go:noop,retry:noop,error:'',
  }));
  assert.doesNotMatch(html,/cs-video-remix-entry|视频复刻|选择复刻方式/u);
  if(!embedded)assert.match(html,/<header><h2>.*?<\/h2><button title="收起场景栏"/);
  if(!image){
   assert.match(html,/爆款原片复刻/u);
  }
 }
 let closes=0,choice='';
 const chooser={current:{close:()=>{closes++;}} as HTMLDialogElement};
 const fromHome=RemixChoiceDialog({chooser,choose:(id,mode)=>{choice=id+'-'+mode;}});
 click(fromHome,'关闭');assert.equal(choice,'');
 const workspace=readFileSync('src/commerce/components/commerce-agent/workspace.tsx','utf8');
 assert.doesNotMatch(workspace,/<StudioScenes[^>]*openRemix=|videoRemixAction/);
 assert.match(workspace,/isStudioHome&&<RemixChoiceDialog/);
 const fn=workspace.slice(workspace.indexOf('async function openCreatorProject('),workspace.indexOf('const openCreativeSkill:'));
 const compiled=ts.transpileModule(fn,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const requests:{route:string;body:Record<string,unknown>}[]=[],destinations:string[]=[];
 const origin='https://example.invalid';
 const start=runInNewContext(compiled+';openCreatorProject',{
  URL,window:{location:{origin}},crypto,homeTransfer:{current:null},navigationSequence:{current:1},
  currentTab:{current:'home'},homeDocument:{current:{text:''}},homeTransferPlan:()=>({slots:[]}),materialRef:{current:{home:[],video:[{type:'image/png',serverId:'character-image'}]}},
  api:async(route:string,body:Record<string,unknown>)=>{
   requests.push({route,body});return {session:{id:'new-workspace'}};
  },
  navigatePath:async(destination:string)=>{destinations.push(destination);return true;},
  showNotice:(message:string)=>assert.fail(message),
 }) as (kind:string,url:string,note:string,source:string,mode:string)=>Promise<void>;
 const modes=['depth','shots','elements','original'];
 for(const [index,[name,,,route]] of remixMethods.entries()){
  click(fromHome,name);assert.equal(choice,'replicate-'+modes[index]);
  const mode=modes[index];
  await start('replicate',route,'','home',mode);
  const request=requests[index];
  const url=new URL(destinations[index],origin);
  assert.equal(leavesMediaVisit('video',url),false);
  assert.equal(url.pathname,'/toolbox/depth-video-clone');
  const sessionKey='session';
  assert.equal(url.searchParams.get(sessionKey),'new-workspace');
  url.searchParams.delete(sessionKey);
  assert.equal(url.pathname+url.search,route);
  assert.equal(request.route,'/api/commerce/depth-video-clones');
  assert.equal(request.body.action,'open');
  assert.equal(request.body.elementMode,mode==='elements');
  assert.equal(request.body.remixMethod,mode==='original'||mode==='shots'?mode:undefined);
  assert.doesNotMatch(JSON.stringify(request.body),/character-image/);
 }
 assert.equal(closes,5);
 assert.equal(requests.length,4);
 await start('replicate','/toolbox/hot-video-remix?mode=shots','','home','shots');
 assert.equal(requests[4].route,'/api/commerce/prompt-assist');
 assert.equal(requests[4].body.action,'open-reference');
 assert.equal(new URL(destinations[4],origin).searchParams.get('projectId'),'new-workspace');
 console.log(JSON.stringify({passed:true,scenarios:catalog.scenarios.length,choices:4,embedded:true,reordered:true,cancellation:true,network:0,paid:0}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
