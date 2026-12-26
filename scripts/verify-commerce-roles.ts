import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import type {JobInput} from '../src/commerce/server/jobs';
import {formatRole,indexRoles,readRole,roleFromEntry,type RoleVersion} from '../src/commerce/shared/commerce-roles';

async function main(){
 const root=path.resolve('.codex-evidence','role-test-'+randomUUID());mkdirSync(root,{recursive:true});
 process.env.COMMERCE_DATA_DIR=root;process.env.SHARED_CONFIGURATION_ENABLED='0';
 const original=globalThis.fetch;
 let network=0;
 globalThis.fetch=async()=>{network++;throw Error('No network in role tests');};
 try{
  const {roleEntries,resolveRole,releaseRoleIndex,roleSystemPrompt}=await import('../src/commerce/server/commerce-roles');
  const {resolveCommercePromptPackageIdentity:identity,sameCommercePromptPackageIdentity:same}=await import('../src/commerce/server/prompt-package-identity');
  const {cardContractHash}=await import('../src/commerce/server/card-acceptance');
  const {applySelectedCommerceVersions}=await import('../src/commerce/server/configuration-admin');
  const {compileCommercePrompt}=await import('../src/commerce/server/prompt-compiler');
  const {openDirector}=await import('../src/commerce/server/director-conversation');
  const {claimDirectorTurn,validateDirectorSelections}=await import('../src/commerce/server/director-turn-claim');
  const {storeAsset}=await import('../src/commerce/server/assets');
  const {get}=await import('../src/commerce/server/store');
  const entries=roleEntries();
  assert.equal(entries.length,new Set(entries.map(row=>row.key)).size);
  assert.ok(entries.length>=97);
  for(const entry of entries){
    const role=readRole(roleFromEntry(entry));
    assert.ok(formatRole(role).includes(entry.baseline.trim()),entry.key);
    const row={id:randomUUID(),version:1,name:entry.name,promptKey:'role.own',content:JSON.stringify(role)};
    const scene=entry.key.startsWith('scene.'),agent=entry.key.startsWith('agent.')&&entry.key!=='agent.chat';
    const operation=scene?'director.default-director':agent?'agent.chat':entry.key;
    const input=scene?{directorTurn:{settings:{sceneTask:entry.key.slice(6)}}}:agent?{skillId:entry.key.slice(6)}:{};
    const binding=resolveRole(operation,input,[row]);assert.equal(binding?.target,entry.key);
    const kind=entry.key.startsWith('image.')||entry.key==='detail-set.generate'?'image':entry.group==='视频制作'?'video':'agent';
    const systemPrompt=roleSystemPrompt('保留基础合同',{kind,prompt:'我做外套',purpose:agent?'agent':operation,skillId:agent||kind==='image'?entry.key.split('.')[1]:undefined},binding);
    const compiled=compileCommercePrompt({systemPrompt,userRequest:'我做外套',knowledge:[],materialBindings:'',configuredFields:{}});
    assert.ok(compiled.includes('保留基础合同')&&compiled.includes(binding!.instruction)&&compiled.includes('我做外套'),entry.key);
    if(scene||agent)assert.equal(resolveRole(operation,{},[row]),undefined);
  }
  const keys=['scene.turn-proof','director.default-director','image.default'];
  assert.ok(keys.every(k=>entries.some(row=>row.key===k)));
  const originalRole=roleFromEntry(entries.find(row=>row.key===keys[0])!);
  const role={...originalRole,targets:[keys[0],keys[2]],mission:'独立验收样例，不能进入会员快照'};
  const row:RoleVersion={id:randomUUID(),promptKey:'role.own',name:'角色甲',version:1,content:JSON.stringify(role)};
  const map=indexRoles([row]);assert.equal(map.size,2);
  assert.equal(map.has(keys[1]),false);
  assert.equal(indexRoles([{...row,content:JSON.stringify({...role,targets:[],enabled:false})}]).size,0);
  for(const input of [{targets:[]},{targets:[keys[0],keys[0]]},{targets:['*']},{method:''},{review:'x'.repeat(2001)},{callback:'http'}])assert.throws(()=>readRole({...role,...input}));
  assert.throws(()=>indexRoles([row,row]),/多个版本/);
  assert.throws(()=>indexRoles([row,{...row,promptKey:'role.other'}]),/多个角色/);
  const cardId=randomUUID(),promptRow={...row,prompt_key:row.promptKey,status:'draft'};
  const cards=[{card_id:cardId,executor_type:'director'}],routes=[{operation_id:keys[1]},{operation_id:keys[2]}];
  const stable=new Map([[cardId,'default-director']]);
  assert.equal(releaseRoleIndex([promptRow],cards,routes,stable).size,2);
  assert.throws(()=>releaseRoleIndex([promptRow],cards,routes.slice(1),stable),/未找到/);
  assert.throws(()=>releaseRoleIndex([promptRow],[{...cards[0],prompt_version_id:row.id}],routes,stable),/基础提示词/);
  const newId=randomUUID();
  assert.deepEqual(applySelectedCommerceVersions([row.id],[{...promptRow,id:newId}],[promptRow],'prompt_key'),[newId]);
  const input={kind:'agent' as const,purpose:'agent'},options={prompt:{id:'agent',content:'原规则',version:1},authority:'published-release' as const};
  const stamp=identity(input,{...options,role:map.get(keys[0])});
  assert.ok(!JSON.stringify(stamp).includes(role.mission));
  assert.ok(same(stamp,JSON.parse(JSON.stringify(stamp))));
  assert.ok(!same(stamp,identity(input,options)));
  assert.ok(!same(stamp,identity(input,{...options,role:{...map.get(keys[0])!,versionId:newId}})));
  assert.notEqual(cardContractHash(cards[0],row.id),cardContractHash(cards[0],newId));
  const owner='test-'+randomUUID();
  const image=await storeAsset(owner,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=','base64'),'image/png','product.png');
  for(const segments of [[30,30,30],[20,20,20],[10,10,10,10,10,10],undefined]){
    const id=randomUUID(),operationId=randomUUID(),settings={skillKey:'default-director',sceneTask:'turn-proof',spokenLanguage:'中文',selections:{},generateAudio:true,durationSeconds:segments?.reduce((a,b)=>a+b,0)||15,...(segments?{scriptSegments:segments}:{})};
    const conversation=openDirector(owner,id,settings);
    const job={requestId:operationId,kind:'agent',purpose:'director',director:'default-director',conversationId:id,prompt:'我开童装店。想做一段外套袖口的反转短剧。',references:[],scriptDuration:settings.durationSeconds,spokenLanguage:'中文',generateAudio:true,
      directorTurn:{conversationId:id,operationId,settings:conversation.settings,references:[],expectedScriptMessageId:null,outputProtocol:'director-script/v2'}} as unknown as JobInput;
    for(const raw of [{scriptSegments:[31,2]},{scriptSegments:[1,1]},{scriptSegments:['30',30,30]},{unknownSetting:true}]){
      assert.throws(()=>claimDirectorTurn(owner,{...job,directorTurn:{...job.directorTurn!,settings:{...settings,...raw}}} as unknown as JobInput,randomUUID()),/声明/);
    }
    const custom=roleSystemPrompt('执行约束',job,map.get(keys[0]));
    assert.ok(custom.includes(role.mission)&&custom.includes('纯文字策划'));
    if(segments?.length===3)assert.ok(custom.includes(segments[0]===30?'60–90':'40–60'));
    // The prompt builder can describe a text draft. This scene requires a real asset at claim.
    assert.throws(()=>claimDirectorTurn(owner,job,randomUUID()),/请先添加素材/);
    const slot=validateDirectorSelections(conversation.settings).slots.find(s=>s.kinds.includes('image')&&s.label!=='角色');
    assert.ok(slot);
    const references=[{id:image.id,slot:slot.key}];
    claimDirectorTurn(owner,{...job,references,directorTurn:{...job.directorTurn!,references}} as JobInput,randomUUID());
    const stored=get<typeof conversation>('director-conversations',id,owner)!;
    assert.equal(stored.messages.length,2);assert.deepEqual(stored.settings.scriptSegments,segments);
  }
  assert.equal(network,0);
  console.log(JSON.stringify({entries:entries.length,groups:Object.fromEntries([...new Set(entries.map(r=>r.group))].map(group=>[group,entries.filter(r=>r.group===group).length])),claims:4,rejectedClaims:20,network,passed:true}));
 }finally{globalThis.fetch=original;}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
