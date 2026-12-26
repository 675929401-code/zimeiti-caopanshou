import {orderedVideoReferences,referenceProblem,videoReferencePlan,type NamedReference} from '../shared/director-reference-names';
import type {compileCommercePrompt} from './prompt-compiler';

type RollingContext = Pick<Parameters<typeof compileCommercePrompt>[0],'systemPrompt'|'knowledge'> & {
  named:boolean;
  director:boolean;
  roles?:{slot:string;sceneRole?:string}[];
};
// The parent coordinates the run and is never dispatched. Freeze just the reusable
// instructions in its private, receipt-bound field. Child jobs compile their own shots.
export function freezeRollingContext(context:RollingContext){
  return JSON.stringify({schema:'commerce/rolling-context/v1',...context});
}
export function readRollingContext(compiled:string,legacyNamed:boolean):RollingContext{
  if(compiled.startsWith('{"schema":"commerce/rolling-context/v1",')){
    const value=JSON.parse(compiled);
    if(typeof value.systemPrompt!=='string'||!Array.isArray(value.knowledge)||typeof value.named!=='boolean')throw Error('原视频任务的编导配置不完整');
    return value;
  }
  // Older jobs saved a compiled full-length script. Keep the platform and published
  // instruction blocks only. Never replay the parent's timeline as system text.
  const boundary=compiled.search(/^【(?:素材编号与职责|管理员配置的输入字段|用户本轮要求)】/mu);
  if(boundary<0)throw Error('旧任务缺少可独立恢复的全片设定，已停止续接。');
  return {systemPrompt:compiled.slice(0,boundary).trim(),knowledge:[],named:legacyNamed,director:false};
}

export function checkedVideoPlan(refs:readonly NamedReference[],text:string){
  const plan=videoReferencePlan(refs,text);
  // The worker's hidden continuation frame is never an extra user attachment.
  const problem=referenceProblem(text,plan.labels.filter((_,i)=>refs[i].slot!=='continuation'));
  if(problem)throw Error(problem);
  return plan;
}

export async function resolveVideoFiles<T extends {slot?:string}>(refs:readonly T[],
  resolve:(reference:T)=>Promise<{type:string;url:string|undefined}>){
  const images:string[]=[],audios:string[]=[],videos:string[]=[];
  for(const ref of orderedVideoReferences(refs)){
    const {type,url}=await resolve(ref);
    if(!url||!url.trim())throw Error('参考素材没有可用的文件地址。');
    if(images.includes(url)||audios.includes(url)||videos.includes(url))throw Error('存在重复参考文件，请用同一编号引用同一份素材，避免模型合并后错位。');
    if(type.startsWith('image/'))images.push(url);
    else if(type.startsWith('audio/'))audios.push(url);
    else if(type.startsWith('video/'))videos.push(url);
    else throw Error('视频参考文件类型无效。');
  }
  return {images,audios,videos};
}
