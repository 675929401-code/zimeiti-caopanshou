import {createHash} from 'node:crypto';
import {stableJson} from './configuration-platform';
import {get} from './store';
import type {CardCanaryExecutionContext,JobInput} from './jobs';
import {creativeDirection} from './creative-direction';
import {trialSceneDirection} from './director-trial-scene';
import {directorOutputContract,DIRECTOR_OUTPUT_PROTOCOL} from './director-output';
import type {DirectorSettings} from './director-conversation-schema';

type TrialQuote={
  schema:string;owner:string;id:string;actorId:string;input:JobInput;inputFingerprint:string;releaseId:string;
  stableKey:string;manifestSha256:string;cardVersionId:string;modelId:string;modelConfigHash:string;
  context:CardCanaryExecutionContext;jobId?:string;status:string;expiresAt:number;
};
type Evidence={
  quoteId?:string;inputFingerprint?:string;clientRequestId?:string;releaseId?:string;cardVersionId?:string;
  promptVersionId?:string;routeVersionId?:string;manifestSha256?:string;modelConfigHash?:string;
};

// Director trials take their authority from the server-held quote and candidate.
// A request body or the purpose string alone is never sufficient.
export function assertDirectorTrial(owner:string,operation:string,input:JobInput,binding:Evidence|undefined,
  phase:{candidate:CardCanaryExecutionContext;modelId:string}|{jobId:string;modelId:string}){
  const q=binding?.quoteId?get<TrialQuote>('card-canary-quotes',binding.quoteId,owner):undefined;
  const key=input.director;
  if(!q||!binding||q.schema!=='commerce-card-canary-quote/v2'||!q.actorId||q.owner!==owner||
    input.kind!=='agent'||input.purpose!=='commerce-card-canary'||!key||operation!=='director.'+key||key!==q.stableKey||
    input.requestId!==q.id||q.id!==binding.quoteId||q.id!==binding.clientRequestId||binding.inputFingerprint!==q.inputFingerprint||
    input.modelId!==q.modelId||phase.modelId!==q.modelId||q.context?.card?.executorType!=='director'||
    input.trialScene!==q.context.scene?.task||input.directorTurn!==undefined||
    q.context.card.id!==q.cardVersionId||q.context.card.stableKey!==key||q.context.route.operationId!==operation||
    stableJson(input)!==stableJson(q.input)||createHash('sha256').update(stableJson(q.input)).digest('hex')!==q.inputFingerprint)
    throw Error('编导验收与原报价不一致，请核对卡片、模型和输入');
  if('candidate' in phase){
    const c=phase.candidate;
    if(q.status!=='quoted'||q.expiresAt<=Date.now()||c.releaseId!==q.releaseId||c.manifestSha256!==q.manifestSha256||
      c.card.id!==q.cardVersionId||c.card.executorType!=='director'||c.card.stableKey!==key||
      c.route.id!==q.context.route.id||c.route.operationId!==operation||c.prompt.id!==q.context.prompt.id||
      stableJson(c.scene??null)!==stableJson(q.context.scene??null)||c.role?.target!==q.context.role?.target||
      c.role?.versionId!==q.context.role?.versionId)throw Error('编导验收候选已变化，请核对原报价');
  }else if(q.jobId!==phase.jobId||q.status!=='submitted'||binding.cardVersionId!==q.cardVersionId||
    binding.releaseId!==q.releaseId||binding.manifestSha256!==q.manifestSha256||binding.modelConfigHash!==q.modelConfigHash||
    binding.promptVersionId!==q.context.prompt.id||binding.routeVersionId!==q.context.route.id){
    throw Error('编导验收未绑定原任务，不可派发');
  }
}

export function trialDirection(input:JobInput,files:{type:string;name:string}[],candidate?:CardCanaryExecutionContext){
  if(candidate?.card.executorType!=='director'||input.purpose!=='commerce-card-canary')return '';
  const settings:DirectorSettings={skillKey:candidate.card.stableKey,sceneTask:candidate.scene?.task,selections:(input.configuredFields||{}) as DirectorSettings['selections'],
    durationSeconds:Number(input.scriptDuration),spokenLanguage:String(input.spokenLanguage),generateAudio:input.generateAudio!==false};
  const contract=candidate.prompt.content?.includes(directorOutputContract.trim())?'':directorOutputContract;
  const fixed={schema:DIRECTOR_OUTPUT_PROTOCOL,skillKey:settings.skillKey,durationSeconds:settings.durationSeconds,spokenLanguage:settings.spokenLanguage,generateAudio:settings.generateAudio};
  const instructions=creativeDirection({settings,expectedScriptMessageId:candidate.canaryScenario?.sourceJobId||null,
    outputProtocol:DIRECTOR_OUTPUT_PROTOCOL,references:(input.references||[]).map((r,i)=>({...r,name:files[i]?.name,type:files[i]?.type}))},
    input.prompt.replace(/^\[COMMERCE-CARD-CANARY-[^\]]+\]\s*/u,''),!!candidate.role);
  return [contract,instructions,candidate.scene&&trialSceneDirection(candidate.scene,files),'根对象必须逐项沿用本次卡片与语言时长设置 '+JSON.stringify(fixed),
    'COMMERCE-CARD-CANARY 开头的方括号编号仅用于本站记账，成稿中不要出现。'].filter(Boolean).join('\n');
}
