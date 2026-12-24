import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {activeWorkflow,creativeFirstTurn,creativeWorkflows} from '../src/features/commerce-studio/creative-workflows';
import {videoDraftRoute} from '../src/features/commerce-studio/scene-storyboards';

const read=(path:string)=>readFileSync('src/commerce/'+path,'utf8').replace(/\r\n/g,'\n');
const server=read('server/director-conversation.ts');
const workspace=read('components/commerce-agent/workspace.tsx');
const section=(text:string,start:string,end:string)=>{
  const a=text.indexOf(start),b=text.indexOf(end,a);
  assert(a>=0&&b>a,start);
  return text.slice(a,b);
};
function run(source:string,context:Record<string,unknown>){
  const js=ts.transpileModule(source.replace(/^export /gm,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
  return runInNewContext(js,context);
}
// Use only the real read projections and an in-memory fixture, never the commerce store.
const memory=new DatabaseSync(':memory:');
memory.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id)); CREATE INDEX records_owner ON records(bucket,owner,updated)');
const insert=memory.prepare('INSERT INTO records VALUES(?,?,?,?,?)');
type Summary={id:string;jobId?:string;workflowKey?:string;skill?:string;title:string};
type List={items:Summary[];more:boolean};
type Page={id:string;settings:{skillKey:string};workflowKey?:string;messages:{jobId:string}[]};
const {directorHistory,recentDirectorTurns,directorTurnPage,directorPage}=run([
  section(server,'const workflowSignatures=','// Cancel a queued'),
  section(server,'export function directorHistory','export function readDirector'),
  section(server,'export function directorTurnPage','function directorTurnInput'),
  '({directorHistory,recentDirectorTurns,directorTurnPage,directorPage})',
].join('\n'),{db:()=>memory,creativeWorkflows,DirectorConflict:Error}) as {
  directorHistory:(owner:string,skill:string,scene:string,offset:number,key?:string)=>List;
  recentDirectorTurns:(owner:string,offset:number)=>List;
  directorTurnPage:(value:Page,job:string)=>Page;directorPage:(value:Page)=>Page;
};
const cards=[{key:'turn-product',name:'反转带货3.0'},{key:'default-director',name:'默认编导'}];
let draft='',url='';
const noop=()=>{};
const resume=run(section(workspace,'function resumeDirectorConversation','function chooseDirector')+'\nresumeDirectorConversation',{
  directorCards:cards,activeWorkflow,videoDraftRoute,reviewSession:null,studioProjectId:'',readOnlyRecovery:true,assistApplying:false,
  directorReferenceLayout:()=>({}),helperPrompt:'',linkedEditor:()=>({}),restoreDirectorDuration:Number,keepUnsentTurn:noop,
  startEditorRecovery:(next:{director:string})=>{draft=next.director;return true;},rememberTurn:noop,setHistoryRevision:noop,setFocusTurn:noop,
  setScriptView:noop,appliedRouteScene:{},currentTab:{current:'video'},helperMode:true,director:'other',navigatePath:(next:string)=>{url=next;},
  setSelectedDraft:noop,setSelectedJobId:noop,setDirectorOpen:noop,setPreviewTab:noop,
}) as (page:Page,turn?:string)=>boolean;
const label=run('('+section(workspace,'name={row=>row.scene','} resume={resumeDirectorConversation}').slice(6)+')',
  {directorCards:cards,activeWorkflow}) as (row:Summary)=>string;
function seed(id:string,skillKey:string,opening:string,time:number,owner='mine',sceneTask='',postJob=false){
  const settings={skillKey,sceneTask};
  const messages=Array.from({length:24},(_,i)=>({id:id+'-'+i,jobId:id+'-'+Math.floor(i/2),settings,
    role:i%2?'assistant':'user',content:i?'换个结尾':opening,createdAt:time+i,status:'completed'}));
  const value={id,messages,settings};
  insert.run('director-conversations',id,owner,JSON.stringify(value),time);
  if(postJob)insert.run('jobs',id+'-11',owner,JSON.stringify({createdAt:time,status:'succeeded',
    input:{conversationId:id,purpose:'director',prompt:'换个结尾',directorTurn:{settings}}}),time);
  return value;
}
const [replay,remake,comic]=creativeWorkflows;
const opening=(flow:typeof comic|typeof replay|typeof remake)=>creativeFirstTurn(flow,'杯子放到桌上，镜头推近手柄',['@图片1']).message!;
for(const flow of creativeWorkflows){
  const value=seed(flow.key,flow.director,opening(flow),30,'mine','',true);
  const page=directorPage(value),turn=directorTurnPage(value,flow.key+'-11');
  assert.equal(page.messages.length,20);assert.equal(turn.messages.length,2);
  for(const projected of [page,turn]){
    assert.equal(projected.workflowKey,flow.key);assert.equal(projected.settings.skillKey,flow.director);
    assert(resume(projected,projected===page?'':flow.key+'-11'));
    assert.equal(draft,flow.key);assert.equal(url,videoDraftRoute(flow.key,true).path);
  }
  assert(!('workflowKey' in value));
  const history=directorHistory('mine',flow.director,'',0,flow.key);
  assert.equal(history.items.length,1);assert.equal(history.items[0].id,flow.key);
}
const base=seed('base',comic.director,'正文引用\n'+opening(comic),40,'mine','',true);
assert.equal(directorPage(base).workflowKey,undefined);
assert(resume(directorPage(base)));assert.equal(draft,comic.director);
seed('ordinary',comic.director,'【反转搞笑1.0】\n只提及名字',41);
seed('wrong',replay.director,opening(comic),45);
seed('scene',replay.director,opening(remake),46,'mine','personal-story');
seed('foreign',comic.director,opening(comic),50,'another','',true);
assert.equal(directorHistory('mine',comic.director,'',0).items.length,2);
assert.equal(directorHistory('mine',replay.director,'',0).items[0].id,'wrong');
assert.equal(directorHistory('mine',replay.director,'personal-story',0).items[0].id,'scene');
assert.throws(()=>directorHistory('mine',comic.director,'',0,replay.key));
const recent=recentDirectorTurns('mine',0).items;
assert.equal(recent.length,4);
assert(!recent.some(row=>row.id==='foreign'));
assert(!JSON.stringify(recent).includes(comic.direction));
for(const row of recent){
  const flow=creativeWorkflows.find(f=>f.key===row.id);
  assert.equal(row.workflowKey,flow?.key||'');assert.equal(label(row),flow?.name||'反转带货3.0');
}
for(let n=0;n<27;n++){
  seed('comic-'+n,comic.director,opening(comic),101+n*2);
  seed('turn-'+n,comic.director,'普通会话',102+n*2);
}
const first=directorHistory('mine',comic.director,'',0,comic.key),second=directorHistory('mine',comic.director,'',25,comic.key);
assert(first.more&&!second.more);
assert.equal(first.items.length,25);assert.equal(second.items.length,3);
assert.equal(new Set([...first.items,...second.items].map(item=>item.id)).size,28);
assert([...first.items,...second.items].every(row=>row.id.startsWith('comic-')));
assert.match(workspace,/name=\{workflow\?\.flow\.name\|\|sceneCard\?\.name\|\|directorSpec\.name\} skill=\{directorSpec\.key\} scene=\{sceneTask\} workflowKey=\{workflow\?\.flow\.key\}/);
assert.match(read('components/commerce-agent/director-history.tsx'),/workflow:workflowKey/);
assert.match(read('components/commerce-agent/director-recent.tsx'),/page\.workflowKey/);
memory.close();
console.log('PASS director workflow identity across history, pagination, recent turns and routes with original skill and owner isolation');
