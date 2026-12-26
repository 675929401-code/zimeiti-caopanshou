import type {MemberSkill} from './member-skills';

export const services=[{name:'钉钉',icon:'/commerce/dingtalk-mark.png',description:'连接钉钉团队的工作内容与协作应用。'},{name:'飞书',icon:'/commerce/feishu-mark.png',description:'连接飞书或 Lark 工作空间中的文档与协作工具。'}];
export type MarketTab='market'|'installed'|'connectors'|'experts'|'installed-experts';
export type MarketNavigation={
  tab:MarketTab;
  service:string;
  changeTab:(tab:MarketTab)=>void;
  closeEntry:()=>void;
};

export function marketTab(view:string):MarketTab{
  return view==='installed'||view==='connectors'||view==='experts'||view==='installed-experts'?view:'market';
}

// The former scene directory and bookmarks without a view open the same catalog.
// Draft text stays in the current member's transient workspace.
export function resolveMarketEntry(url:URL,rawDraft?:string|null){
  const requested=url.searchParams.get('view')||'';
  let draft:{id:string;text:string}|null=null;
  if(requested==='save'&&rawDraft){
    try{
      const value=JSON.parse(rawDraft);
      if(typeof value?.id==='string'&&typeof value.text==='string')draft={id:value.id,text:value.text};
    }catch{/* A stale bookmark still opens the skill catalog. */}
  }
  const view=draft?'save':marketTab(requested);
  const service=view==='connectors'?services.find(s=>s.name===url.searchParams.get('service'))?.name||'':'';
  url.searchParams.set('view',view);
  if(!service)url.searchParams.delete('service');
  return {view,service,draft};
}

export function marketPath(tab:MarketTab='market',service=''){
  const params=new URLSearchParams({view:tab});
  if(tab==='connectors'&&services.some(s=>s.name===service))params.set('service',service);
  return '/skills?'+params;
}

const aliases:Record<string,string>={
  'video-voiceover':'视频配音',
  'speech-cut':'口播精简 删除停顿 静音', 'speech-pace':'调整时长 变速 加速 减速 语速',
  'viral-breakdown':'爆款拆解包 原片复刻包 复刻与超越 创意投喂包 超越二创',
  'reverse-video':'拆片 参考片 分镜', 'replicate-video':'爆款复刻 换品', 'detail-set':'商详 套图 商品详情页',
  'content-clips':'剪辑 裁切', 'demux':'提取声音 分轨', 'captions':'字幕 识别', 'ad-spec':'转码 分辨率'
};

const contains=(text:string,query:string)=>text.toLowerCase().includes(query.trim().toLowerCase());
export function matchesSkill(item:MemberSkill,query:string){
  return contains([item.name,item.description,aliases[item.id]].join(' '),query);
}
export function matchesService(item:{name:string;description:string},query:string){
  return contains(item.name+' '+item.description,query);
}
