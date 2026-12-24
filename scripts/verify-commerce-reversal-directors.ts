// No browser, production state or model calls. Exercise each director with
// identical text as well as its own brief so the words cannot choose the role.
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import briefs from './fixtures/commerce-reversal-briefs.json';
import {directorScenes,sceneBriefKey} from '../src/commerce/shared/director-scenarios';
import {roleFromEntry,type RoleVersion} from '../src/commerce/shared/commerce-roles';
import {scanFacts} from '../src/commerce/shared/product-facts';
import {sceneKeys} from '../src/features/commerce-studio/routes';
import {manualSceneNeeded,visibleSceneCards} from '../src/features/commerce-studio/scene-storyboards';
import type {DirectorTurnContext} from '../src/commerce/server/director-conversation-schema';

const cases=[
  ['reverse-v02-v1','turn-product','反转带货3.0','误读的角度'],
  ['reverse-v03-v1','turn-store','反转到店3.0','服务人员不代替客人做决定'],
  ['reverse-v04-v1','turn-proof','反转打脸3.0','当场撤回或改变'],
] as const;
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const operation='director.default-director',skillKey='default-director';
const state=globalThis as typeof globalThis&{commerceDatabase?:DatabaseSync};
const original=globalThis.fetch;
let network=0;
async function main(){
  assert.ok(!state.commerceDatabase);
  const db=state.commerceDatabase=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id));');
  globalThis.fetch=async()=>{network++;throw Error('No network in this check');};
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  try{
    const {roleEntries,resolveRole,roleTarget,roleSystemPrompt}=await import('../src/commerce/server/commerce-roles');
    const {resolveCommercePromptPackageIdentity:identity}=await import('../src/commerce/server/prompt-package-identity');
    const {directorCatalog}=await import('../src/commerce/server/director-catalog');
    const {directorSettings,openDirector,prepareDirectorScene}=await import('../src/commerce/server/director-conversation');
    const {sceneDirection}=await import('../src/commerce/server/director-scene-brief');
    const {compileCommercePrompt}=await import('../src/commerce/server/prompt-compiler');
    const {put}=await import('../src/commerce/server/store');
    const owner='isolated-reversal',photo=randomUUID(),catalog=directorCatalog();
    put('assets',photo,owner,{id:photo,owner,type:'image/png',name:'样杯.png',size:1024,createdAt:Date.now(),source:'upload'});
    const menu=visibleSceneCards(catalog);
    const entries=roleEntries([],[]);
    const roles=cases.map(([,scene])=>{
      const entry=entries.find(r=>r.key==='scene.'+scene);
      assert.ok(entry);
      return roleFromEntry(entry);
    });
    const versions:RoleVersion[]=roles.map((role,index)=>({
      id:'v1-'+index,promptKey:'role.reversal-'+index,version:1,name:cases[index][2],content:JSON.stringify(role)
    }));
    assert.deepEqual(Object.keys(briefs),cases.map(([tag])=>tag));
    const session=cases.map(()=>randomUUID()),rows=[];
    const prompt={id:'offline',content:'输出协议',version:1};
    const configure=(scene:typeof cases[number][1])=>directorSettings({
      skillKey,sceneTask:scene,durationSeconds:15,spokenLanguage:'中文',generateAudio:true,selections:{}
    });
    for(const [i,[tag,scene,name,signature]] of cases.entries()){
      const {question,key}=briefs[tag],id=session[i],settings=configure(scene);
      assert.equal(key,'scene.'+scene);
      assert.equal(briefs[tag].name,name);
      assert.equal(directorScenes[scene].name,name);
      assert.equal(menu.filter(c=>c.name===name&&sceneKeys[c.key]===scene).length,1);
      assert.ok(manualSceneNeeded(scene,catalog));
      assert.deepEqual(roles[i].targets,[key]);
      assert.deepEqual(scanFacts(question),[],tag+' staging or camera cues sent to product confirmation');
      assert.ok(scanFacts(question+' 单价49元。').length>0);
      const references=[{id:photo,slot:'reference_1',type:'image/png',name:'样杯.png'}];
      const body={id,settings,expectedScriptMessageId:null,message:question,references:[{id:photo,slot:'reference_1'}]};
      const first=openDirector(owner,id,settings);
      assert.equal(first.messages.length,0);
      const prepared=prepareDirectorScene(owner,body);
      assert.equal(prepared.scene,name);
      assert.equal(prepared.duration,15);
      assert.deepEqual(prepared.stages,directorScenes[scene].fields);
      assert.equal(prepared.references.length,1);
      assert.deepEqual(prepared.references[0],{number:1,name:'样杯.png',role:'@图片1'});
      assert.throws(()=>prepareDirectorScene(owner,{...body,references:[]}),{code:'DIRECTOR_REFERENCE_COUNT_INVALID'});
      assert.throws(()=>prepareDirectorScene(owner,{...body,expectedScriptMessageId:randomUUID()}),{code:'DIRECTOR_STALE_SCRIPT'});
      for(const [,other] of cases){
        if(scene===other)continue;
        const different=configure(other);
        assert.throws(()=>openDirector(owner,id,different),{code:'DIRECTOR_SKILL_CHANGED'});
        assert.throws(()=>prepareDirectorScene(owner,{...body,settings:different}),{code:'DIRECTOR_SKILL_CHANGED'});
      }
      assert.equal(openDirector(owner,id,settings).settings.sceneTask,scene);
      const directorTurn:DirectorTurnContext={conversationId:id,operationId:randomUUID(),expectedScriptMessageId:null,
        settings,references,outputProtocol:'director-script/v2'};
      const request={kind:'agent',purpose:'director',director:skillKey,directorTurn,prompt:question} as const;
      assert.equal(roleTarget(operation,request),key);
      const bound=resolveRole(operation,request,versions);
      assert.equal(bound?.target,key);
      assert.equal(bound?.versionId,versions[i].id);
      const direction=sceneDirection(scene,references);
      assert.ok(direction.includes(name));
      const editable=cases.map(([,s])=>({promptKey:sceneBriefKey(s),content:'检查独立配置-'+s}));
      const custom=sceneDirection(scene,references,editable);
      for(const [,s] of cases)assert.equal(custom.includes('检查独立配置-'+s),s===scene);
      for(const [topic,brief] of Object.entries(briefs)){
        const input={...request,prompt:brief.question};
        for(const binding of [undefined,bound]){
          const system=roleSystemPrompt(prompt.content,input,binding);
          const compiled=compileCommercePrompt({systemPrompt:system+'\n'+direction,knowledge:[],
            configuredFields:{directorSettings:settings},materialBindings:'参考1：图片 样杯.png',userRequest:brief.question});
          assert.equal(compiled.split(brief.question).length,2);
          for(const [,s,,marker] of cases)assert.equal(system.includes(marker),scene===s,tag+' with '+topic+' leaked or missed '+marker);
          assert.ok(compiled.includes('不得编造价格')&&compiled.includes('参考1：图片 样杯.png'));
        }
      }
      const revised=roleSystemPrompt(prompt.content,{...request,prompt:'只改第二镜，改为向左看。',
        directorTurn:{...directorTurn,expectedScriptMessageId:randomUUID()}});
      assert.ok(revised.includes('第2镜')&&!revised.includes(signature));
      const same={...request,prompt:briefs['reverse-v02-v1'].question};
      const stamp=identity(same,{authority:'legacy-local',prompt}).packageSha256;
      const active=identity(same,{authority:'published-release',prompt,role:bound}).packageSha256;
      const changed=versions.map((v,n)=>n===1?{...v,id:'v2-1',version:2,content:JSON.stringify({...roles[n],method:roles[n].method+' 测试变更。'})}:v);
      const after=identity(same,{authority:'published-release',prompt,role:resolveRole(operation,same,changed)}).packageSha256;
      assert.equal(active!==after,scene==='turn-store');
      rows.push({tag,name,scene,key,questionHash:hash(question),stages:prepared.stages,stamp,configuredFixture:active,
        ownTextAndImageRole:true,otherScenesRefused:2,staleEditRefused:true,otherRoleVersionUnaffected:scene!=='turn-store'});
    }
    assert.equal(roleTarget(operation,{directorTurn:{settings:{sceneTask:'reversal-payoff'}}}),'scene.reversal-payoff');
    assert.equal(new Set(rows.map(v=>v.stamp)).size,3);
    assert.equal(new Set(rows.map(v=>v.configuredFixture)).size,3);
    assert.equal(new Set(roles.map(v=>v.method)).size,3);
    assert.equal(new Set(roles.map(v=>v.evidence)).size,3);
    const shared=(['mission','method','evidence','adaptation','review'] as const).filter(field=>new Set(roles.map(r=>r[field])).size===1);
    assert.equal(network,0);
    console.log(JSON.stringify({passed:true,scope:'offline templates, fixture versions, synthetic image metadata only',
      rows,shared,textRoleCombinations:9,paths:['builtin','fixture-role'],network,paid:0,modelOutputs:0}));
  }finally{globalThis.fetch=original;delete state.commerceDatabase;db.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
