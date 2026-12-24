import assert from 'node:assert/strict';
import {commerceV2DirectorDefinition, publicCommerceV2DirectorCatalog} from '../src/commerce-v2/server/director-registry';
import {directorCatalog, findDirectorCard} from '../src/commerce/server/director-catalog';
import {GET as memberOperationCatalog} from '../src/app/api/commerce/operations/route';

async function verify() {
  // Use the same in-process published snapshot the configuration loader would expose.
  const card = (key:string, promptId:string, visibility = 'members') => ({
    stableKey:key, executorType:'director', status:'published', promptVersionId:promptId,
    display:{name:key,description:'测试',category:'电商带货',recommended:false,icon:'',sortOrder:1,visibility},
    materialSlots:[],inputFields:[],
  });
  const prompt = (key:string, id:string) => ({id,promptKey:'director.'+key,version:1,name:key,content:'仅服务端可见 '+id});
  const route = (key:string) => ({operationId:'director.'+key,label:key,modelKind:'agent',version:1,primaryModelId:'fixture'});
  const session = (globalThis as unknown as {commerceConfigurationCache:{value:unknown;checkedAt:number;error?:string}}).commerceConfigurationCache;
  const builtIn='ecommerce-function-demo';
  const fields=[{id:'spokenLanguage',type:'select'},{id:'scriptDuration',type:'number',title:'脚本时长（秒）',required:true,defaultValue:15,validation:{min:4,max:60}},{id:'generateAudio',type:'boolean'}];
  const limited=fields.map(f=>f.validation?{...f,validation:{min:4,max:30}}:f);
  session.value={cards:[{...card(builtIn,'demo'),inputFields:fields},{...card('custom','c1'),inputFields:fields},{...card('default-director','d1'),inputFields:limited}]};
  assert.equal(findDirectorCard(builtIn)?.inputFields?.[1].validation?.max,90);
  assert.equal(findDirectorCard('custom')?.inputFields?.[1].validation?.max,60);
  assert.equal(findDirectorCard('default-director')?.inputFields?.[1].validation?.max,30);
  assert.equal(fields[1].validation?.max,60);
  session.value = {cards:[card('alpha','a1')],prompts:[prompt('alpha','a1')],routes:[route('alpha')]};
  session.checkedAt=Date.now();
  const [alpha]=await publicCommerceV2DirectorCatalog();
  assert.equal(alpha.key,'alpha');
  assert.equal('prompt' in alpha,false);
  assert.equal(alpha.configurationIssue,'');
  session.value = {cards:[card('beta','b1'),card('alpha','a2'),card('orphan','missing')],prompts:[prompt('alpha','a1'),prompt('alpha','a2'),prompt('beta','b1')],routes:[route('alpha'),route('beta')]};
  const updated=await publicCommerceV2DirectorCatalog();
  assert.deepEqual(updated.map(row=>row.key),['beta','alpha','orphan']);
  assert.notEqual(updated[1].promptVersion,alpha.promptVersion);
  assert.ok(updated[2].configurationIssue);
  await assert.rejects(commerceV2DirectorDefinition('alpha',alpha.registryVersion,alpha.promptVersion));
  await assert.rejects(commerceV2DirectorDefinition('orphan',updated[2].registryVersion,updated[2].promptVersion));
  const current=await commerceV2DirectorDefinition('alpha',updated[1].registryVersion,updated[1].promptVersion);
  assert.equal(current.prompt,'仅服务端可见 a2');
  session.value = {
    cards:[card('alpha','a2'),card('internal','i1','admins'),card('hidden','h1','hidden')],
    prompts:[prompt('alpha','a2'),prompt('internal','i1'),prompt('hidden','h1')],
    routes:[route('alpha'),route('internal'),route('hidden')],
  };
  assert.deepEqual(directorCatalog().map(row=>row.key),['alpha']);
  assert.deepEqual(directorCatalog('admin').map(row=>row.key),['alpha','internal']);
  assert.equal(findDirectorCard('internal'),undefined);
  const memberOperations = await (await memberOperationCatalog()).json();
  assert.deepEqual(memberOperations.operations.map((row: { id: string }) => row.id), ['director.alpha']);
  assert.deepEqual((await publicCommerceV2DirectorCatalog()).map(row=>row.key),['alpha']);
  await assert.rejects(commerceV2DirectorDefinition('internal',updated[1].registryVersion,'i1'),/编导不存在/);
  session.value={cards:[],routes:[],prompts:[]};
  assert.deepEqual(await publicCommerceV2DirectorCatalog(),[]);
  console.log('Published registry passed: add, reorder, exact prompt binding, stale draft, isolated invalid card, empty directory and private prompt redaction.');
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
