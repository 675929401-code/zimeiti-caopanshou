import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

// Use the actual editor's estimate key, delayed callback and visible-state calculation.
const source=readFileSync('src/commerce/components/commerce-agent/workspace.tsx','utf8');
const start=source.indexOf('  const estimateKey='),end=source.indexOf('  const modelProblem=',start);
assert.ok(start>0&&end>start);
const code=ts.transpileModule(source.slice(start,end)+'\n({promptHint,missingInput,price:visibleEstimate?.price});',{
  compilerOptions:{target:ts.ScriptTarget.ES2022}
}).outputText;
assert.match(source,/if\(videoPromptIssue\)\{showNotice\(videoPromptIssue\);return;\}/);
assert.match(source,/disabled=\{addingFiles\|\|!!missingInput[^\n]+void generate\(\)/);
assert.match(source,/promptHint&&<small role="status".+>\{promptHint\}<\/small>/);

const rejection='当前视频模型最多接收 2000 字，保留分镜、素材和声音要求后仍有 2351 字。请缩短脚本后再生成，本次未创建付费任务。';
const original={characters:1870,limit:2000,condensed:true};
const quote=(videoPromptUsage?:unknown)=>({quote:{payableTotal:3,videoPromptUsage}});
const image={tab:'image'},locked={modelCatalogs:{video:{userSelectable:false}}};
type Input=Record<string,unknown>;
let estimate:unknown=null;
function render(input:Input={},response?:unknown){
  let calls=0,run!:()=>void,cleanup!:()=>void;
  const view=runInNewContext(code,{
    Error,estimate,canEstimate:true,missingInput:'',tab:'video',creationRevision:'rev1',
    modelIds:{video:'h3',image:'img'},modelCatalogs:{image:{userSelectable:true},video:{userSelectable:true}},
    model:{generationReady:true,memberBilling:{unit:'output_second'}},materials:[],duration:15,
    helperMode:false,imageQueryCurrent:true,videoQueryCurrent:true,applicationCapabilityIssue:'',
    imageModelCapabilityIssue:'',imageExecutionIssue:'',skillId:'test',format:'png',effectiveImageQuality:'',
    directPrompt:'保留全部台词',prompt:'image',aspectRatio:'9:16',resolution:'720p',videoAudioToggleSupported:true,
    outputAudio:true,currentAssistApplication:null,currentDirectorApplication:{id:'draft1'},scriptSourceJobId:'',
    ...input,
    setEstimate:(value:unknown)=>{estimate=value;},
    useEffect:(fn:()=>()=>void)=>{if(response!==undefined)cleanup=fn();},
    setTimeout:(fn:()=>void,ms:number)=>{assert.equal(ms,600);run=fn;},clearTimeout:()=>{},
    api:async(url:string)=>{calls++;assert.equal(url,'/api/commerce/quotes?estimate=1');
      if(response instanceof Error)throw response;
      return response;},
  });
  return {view,fire:()=>{assert.equal(calls,0);run();assert.equal(calls,1);},cancel:()=>cleanup()};
}
async function settle(response:unknown,input:Input={}){
  render(input,response).fire();
  await new Promise(resolve=>setImmediate(resolve));
  return render(input).view;
}
async function main(){
  const success=await settle(quote(original));
  assert.equal(success.promptHint,'发送 1870 / 2000 字，原稿保留');
  assert.equal(success.price,3);
  assert.equal(success.missingInput,'');
  const over=await settle(new Error(rejection));
  assert.match(over.promptHint,/2351 \/ 2000 字，超出 351 字。原稿已保留，请缩短脚本或更换模型/);
  assert.equal(over.missingInput,over.promptHint);
  assert.equal(over.price,undefined);
  for(const change of [{directPrompt:'新稿'},{creationRevision:'rev2'},{modelIds:{video:'other'}},
    {duration:12},{outputAudio:false},{currentDirectorApplication:{id:'draft2'}},{canEstimate:false},image]){
    const changed=render(change).view;
    assert.equal(changed.promptHint,'');assert.equal(changed.missingInput,'');
  }
  await settle(new Error(rejection),locked);
  assert.equal(render({...locked,modelIds:{video:'other'}}).view.promptHint,'');
  for(const err of [rejection+'其他错误',rejection.replace('2351','1999'),rejection.replace('2000','3000'),'请求失败']){
    const result=await settle(new Error(err));
    assert.equal(result.missingInput,'');assert.equal(result.promptHint,'');
  }
  assert.equal((await settle(new Error(rejection),image)).missingInput,'');
  assert.equal((await settle(quote(original),image)).promptHint,'');
  assert.equal((await settle(quote({...original,characters:2000,condensed:false}))).promptHint,'发送 2000 / 2000 字');
  for(const invalid of [undefined,{...original,characters:2001},{...original,limit:'2000'},{...original,condensed:1}]){
    const result=await settle(quote(invalid));
    assert.equal(result.promptHint,'');assert.equal(result.price,3);
  }
  const old=render({},new Error(rejection));
  old.fire();old.cancel();
  const latest=await settle(quote(),{directPrompt:'新稿'});
  assert.equal(latest.price,3);assert.equal(latest.missingInput,'');assert.equal(latest.promptHint,'');
  console.log('Video prompt estimate checks passed (offline).');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
