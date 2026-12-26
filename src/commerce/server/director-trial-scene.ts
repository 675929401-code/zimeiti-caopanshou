import {createHash} from 'node:crypto';
import {directorScenes,isDirectorScene,type DirectorScene} from '../shared/director-scenarios';
import {sceneBriefKey,sceneBriefContent,sceneDirection} from './director-scene-brief';

type CandidatePrompt={promptKey:string;content:string;id:string;version:number};
type Card={stableKey:string;executorType:string;modelPolicy:Record<string,unknown>};

export type TrialScene={
  task:DirectorScene;key:string;content:string;contentSha256:string;
  versionId:string|null;version:number|null;
};

// Trial scenes use ONLY the candidate manifest. Older quotes without a scene retain
// their original contract. An unknown or incompatible selection cannot fall back.
export function trialScene(card:Card,requested:unknown,prompts:readonly CandidatePrompt[]):TrialScene|undefined{
  if(requested===undefined||requested==='')return;
  if(card.stableKey!=='default-director'||card.executorType!=='director'||card.modelPolicy.operationId!=='director.default-director'||!isDirectorScene(requested)){
    throw Error('该试稿场景与当前编导不匹配，请重新选择卡片和场景');
  }
  const key=sceneBriefKey(requested),sources=prompts.filter(p=>p.promptKey===key);
  if(sources.length>1||sources.length===1&&!sources[0].content?.trim())throw Error('候选内的场景提示词重复或为空，请检查版本');
  const source=sources[0],content=sceneBriefContent(requested,sources);
  return {task:requested,key,versionId:source?.id??null,version:source?.version??null,content,
    contentSha256:createHash('sha256').update(content).digest('hex')};
}

export function sceneStamp(scene:TrialScene){
  const {key,versionId,version,contentSha256}=scene;
  return {key,versionId,version,contentSha256};
}
export function describeTrialScene(scene?:TrialScene){
  if(!scene)return {};
  return {sceneTask:scene.task,sceneName:directorScenes[scene.task].name,sceneBriefVersion:scene.version};
}
export function trialSceneDirection(scene:TrialScene,refs:readonly {type?:string;sceneRole?:'character'}[]){
  return sceneDirection(scene.task,refs,[{promptKey:scene.key,content:scene.content}]);
}
