import assert from 'node:assert/strict';
import {formatPromptTime,onlyPromptChanged,promptWindow,restorePromptBody} from '../src/commerce/shared/card-prompt-history';
import {confirmCardPrompt} from '../src/components/admin/commerce-card-activation';

async function main(){
  const key='director.seller';
  const rows=Array.from({length:35},(_,i)=>({prompt_key:key,id:String(i),version:i+1,content:'稿件 '+i,name:'售货'}));
  rows.push({...rows[20],id:'other',prompt_key:'director.other',version:80});
  const window=promptWindow(rows,key);
  assert.equal(window.length,30);
  assert.equal(window[0].version,35);
  assert.equal(window[29].version,6);
  assert.equal(formatPromptTime('2026-12-14T16:30:00Z'),'2026-12-15 00:30');
  assert.throws(()=>restorePromptBody(rows,key,'4',35));
  assert.throws(()=>restorePromptBody(rows,key,'other',35));
  assert.throws(()=>restorePromptBody(rows,key,'6',34));
  assert.equal(restorePromptBody(rows,key,'6',35).content,'稿件 6');
  const a={card_id:'a',display:{name:'卡片',visibility:'members'},prompt_version_id:'a1'};
  assert(onlyPromptChanged(a,{...a,display:{visibility:'members',name:'卡片'},prompt_version_id:'a2'}));
  assert(!onlyPromptChanged(a,{...a,display:{name:'不同名称'}}));
  assert(!onlyPromptChanged(a,{...a,card_id:'b'}));
  assert(!onlyPromptChanged(a,{...a,model_policy:{operationId:'other'}}));
  const trace:string[]=[];
  const empty={added:[],removed:[]};
  let unwanted=false;
  const call=async<T>(path:string,arg?:unknown):Promise<T>=>{
    const input=arg as Record<string,unknown>|undefined;
    trace.push(String(input?.action||'preview'));
    if(input?.action==='contract-test')return {result:{ok:true}} as T;
    if(input?.action==='scoped-draft'){
      assert.deepEqual(input.versions,{cardVersionIds:['draft'],operationRouteIds:[],promptVersionIds:['desired']});
      return {release:{id:'candidate'}} as T;
    }
    if(path.includes('previewReleaseId='))return {preview:{current:{releaseId:'live'},candidate:{releaseId:'candidate'},previewSha256:'hash',
      diff:{changed:true,cards:{added:['draft'],removed:['old']},prompts:{added:['desired'],removed:['prior']},
      routes:unwanted?{...empty,added:['unrelated']}:empty,knowledge:empty,defaultModels:[]}}} as T;
    assert.equal(input?.action,'activate-local-card');
    assert.equal(input?.routeId,'current-route');
    assert.equal(input?.previewSha256,'hash');
    return {release:{id:'candidate'}} as T;
  };
  const input={call,cardKey:'seller',cardId:'draft',promptId:'desired',route:{id:'current-route'},revision:5,
    current:{releaseId:'live',manifest:{promptVersionIds:['prior']}},model:{id:'agent',available:true,displayName:'model',configHash:'cfg'}};
  const result=await confirmCardPrompt(input);
  assert.equal(result.release.id,'candidate');
  assert.deepEqual(trace,['contract-test','scoped-draft','preview','activate-local-card']);
  unwanted=true;
  await assert.rejects(()=>confirmCardPrompt(input),/范围/);
  assert.equal(trace.filter(step=>step==='activate-local-card').length,1);
  console.log('PASS 单卡最近 30 条、时区、版本升序、过期保护、选用旧稿、只更新提示词和跨卡拦截');
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
