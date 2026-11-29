import {get,put} from './store';
import type {JobInput} from './jobs';
import type {AssistSession} from './prompt-assist';
import type {Model} from './models';
import {modelIdentity,ModelChangedBeforeDispatch} from './model-identity';
import {createHash} from 'node:crypto';
import {operationFor} from './operation-routing';
import {template} from './prompts';
import type {AssistApplication} from './prompt-assist-schema';
import type {AssistStage} from './reference-video-schema';
type AssistClaimQuote={id:string;sessionId:string;revision:number;stage:AssistStage;input:JobInput;expiresAt:number;jobId?:string;modelFingerprint:string;routeFingerprint:string};
export function assistRouteIdentity(input:JobInput){const route=operationFor(input),prompt=template(route.promptId);return createHash('sha256').update(JSON.stringify({id:route.id,revision:route.revision,routeDefaultModelId:route.modelId,promptId:prompt.id,promptVersion:prompt.version,prompt:prompt.content})).digest('hex');}
export function verifyAssistDispatch(owner:string,input:JobInput,model:Model){if(!input.purpose?.startsWith('prompt-assist.'))return;const q=get<AssistClaimQuote>('prompt-assist-quotes',input.assistQuoteId||'',owner);if(!q||JSON.stringify(q.input)!==JSON.stringify(input)||!q.jobId&&q.expiresAt<Date.now())throw Error('帮我写需要有效的费用确认');if(modelIdentity(model)!==q.modelFingerprint||assistRouteIdentity(input)!==q.routeFingerprint)throw new ModelChangedBeforeDispatch();const s=get<AssistSession>('prompt-assists',q.sessionId,owner);if(!s||q.jobId&&s.activeJobId!==q.jobId)throw new ModelChangedBeforeDispatch();if(input.purpose==='prompt-assist.breakdown'||input.purpose==='prompt-assist.remix-script'){const payload=JSON.parse(input.prompt),assetId=payload.evidence?.assetId||payload.sourceVideoAssetId,sha256=payload.evidence?.sha256||payload.sourceVideoSha256;if(s.referenceRevision!==payload.referenceRevision||s.referenceVideo?.assetId!==assetId||s.referenceVideo?.sha256!==sha256)throw new ModelChangedBeforeDispatch();}}
type AssistApplicationInput = Pick<JobInput,
  'assistApplicationId' | 'kind' | 'prompt' | 'parentJobId' | 'references' |
  'duration' | 'aspectRatio' | 'resolution' | 'generateAudio'
>;

export function verifyAssistApplication(owner: string, input: AssistApplicationInput) {
  if (!input.assistApplicationId) return;
  const application = get<AssistApplication>('prompt-assist-applications', input.assistApplicationId, owner);
  const session = application ? get<AssistSession>('prompt-assists', application.sessionId, owner) : undefined;
  if (!application || !session || session.activeJobId ||
    session.currentVersionId !== application.versionId || session.script !== application.script ||
    session.analysisJobId !== application.sourceAnalysisJobId ||
    (application.sourceBreakdownJobId && session.breakdownJobId !== application.sourceBreakdownJobId) ||
    input.kind !== 'video' || input.prompt !== application.script || input.parentJobId !== application.scriptJobId ||
    JSON.stringify(input.references || []) !== JSON.stringify(application.references) ||
    input.duration !== application.videoSettings.duration || input.aspectRatio !== application.videoSettings.aspectRatio ||
    input.resolution !== application.videoSettings.resolution || (input.generateAudio ?? true) !== application.videoSettings.generateAudio
  ) {
    throw Error('脚本应用版本与当前正文、素材或视频设置不一致，请重新应用或解除来源绑定');
  }
}
// Called inside createJob's transaction. No asynchronous work or model dispatch here.
export function claimAssist(owner:string,input:JobInput,jobId:string,model:Model){
 if(!input.purpose?.startsWith('prompt-assist.'))return;
 const q=get<AssistClaimQuote>('prompt-assist-quotes',input.assistQuoteId||'',owner);
 if(!q||JSON.stringify(q.input)!==JSON.stringify(input)||q.expiresAt<Date.now())throw Error('帮我写需要有效的费用确认');
 if(modelIdentity(model)!==q.modelFingerprint||assistRouteIdentity(input)!==q.routeFingerprint)throw new ModelChangedBeforeDispatch();
 const s=get<AssistSession>('prompt-assists',q.sessionId,owner);
 if(!s||s.revision!==q.revision||s.activeJobId)throw Error('帮我写内容已更新或已有任务，请重新读取');
 s.activeJobId=jobId;s.activeStage=q.stage;s.error=undefined;s.history.push(jobId);s.revision++;s.updatedAt=Date.now();q.jobId=jobId;
 put('prompt-assists',s.id,owner,s);put('prompt-assist-quotes',q.id,owner,q);
}
