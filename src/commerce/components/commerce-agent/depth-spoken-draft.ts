import {depthSpokenTake,type DepthConfig} from '../../server/depth-video-clone-schema';

export const spokenLabels={auto:'自由生成',custom:'使用我的稿',rewrite:'AI改写'} as const;
export type SpokenMode=keyof typeof spokenLabels;
export type SpokenDrafts={
  custom?:string;
  rewrite?:{spokenSource?:string;spokenScript?:string};
};

// Keep tabs independent within the current workspace. Only the active tab
// belongs to the saved config. A restored rewrite always needs a fresh check.
export function switchSpokenMode(config:DepthConfig,mode:SpokenMode,drafts:SpokenDrafts):DepthConfig{
  const current=config.spokenMode||'auto';
  if(mode===current)return config;
  const {spokenMode:_,spokenConfirmed:__,spokenScript,spokenSource,...base}=config;
  if(current==='custom')drafts.custom=spokenScript;
  if(current==='rewrite')drafts.rewrite={spokenSource,spokenScript};
  if(mode==='auto')return base;
  if(mode==='custom')return {...base,spokenMode:mode,spokenScript:drafts.custom||''};
  return {...base,spokenMode:mode,...drafts.rewrite,spokenConfirmed:false};
}

export function editSpokenSource(config:DepthConfig,source:string):DepthConfig{
  if(config.spokenMode!=='rewrite'||source===config.spokenSource)return config;
  return {...config,spokenSource:source,spokenScript:undefined,spokenConfirmed:false};
}

export function editSpokenScript(config:DepthConfig,script:string):DepthConfig{
  if(config.spokenMode==='rewrite')return {...config,spokenScript:script,spokenConfirmed:false};
  if(config.spokenMode==='custom')return {...config,spokenScript:script};
  return config;
}

export function matchesSpokenRewrite(request:DepthConfig,live:DepthConfig){
  return request.spokenMode==='rewrite'&&live.spokenMode==='rewrite'&&
    request.spokenSource===live.spokenSource&&request.duration===live.duration&&
    request.spokenScript===live.spokenScript&&request.spokenConfirmed===live.spokenConfirmed;
}

export function spokenIssue(config:DepthConfig){
  try{depthSpokenTake(config);return '';}
  catch(error){return (error as Error).message;}
}

export function spokenPace(script:string,duration:number|null){
  if(!duration)return '选择视频时长后可查看建议字数。';
  const count=Array.from(script.replace(/[\p{P}\p{Z}\s]/gu,'')).length;
  const long=count>duration*5;
  return duration+' 秒建议约 '+duration*3+'–'+duration*5+' 字'+
    (long?'，当前稿件偏长，建议精简。':'，按中文口播语速估算。');
}

export function spokenReview(config:DepthConfig,voice?:string){
  const take=depthSpokenTake(config);
  return {
    label:spokenLabels[take?.spokenMode||'auto'],
    script:take?.spokenScript,
    sound:config.generateAudio?(voice?'生成声音，参考音色为「'+voice+'」':'生成声音，由模型选择音色'):'关闭生成声音，成片静音',
  };
}
export type SpokenReview=ReturnType<typeof spokenReview>;
