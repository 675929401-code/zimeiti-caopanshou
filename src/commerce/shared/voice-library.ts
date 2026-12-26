export type LibraryVoice={
  voiceId:string;speakerId:string;name:string;description:string;gender:string;language:string;
  engine:'volcano';available:boolean;priceConfigured:boolean;generationReady:boolean;
  tags?:string[];category?:string;ageBand?:string;modelId?:string;demoUrl?:string;
};
export const voiceAges=['儿童','少年/少女','青年','中年','老年','未标注'] as const;
export const voiceUses=['口播','解说旁白','剧情演绎','情感表达'] as const;
export const voiceGenders=['男声','女声'] as const;
export type VoiceFilters={keyword:string;gender:string;age:string;use:string;language?:string;onlyReady:boolean};
export const emptyVoiceFilters:VoiceFilters={keyword:'',gender:'',age:'',use:'',language:'',onlyReady:false};
export function voiceGender(v:LibraryVoice){return v.gender==='male'?'男声':v.gender==='female'?'女声':'未标注';}
const languageNames:Record<string,string>={
 zh:'中文',en:'英语',ja:'日语',ko:'韩语',es:'西班牙语',pt:'葡萄牙语',fr:'法语',de:'德语',it:'意大利语',
 ar:'阿拉伯语',ru:'俄语',id:'印尼语',ms:'马来语',th:'泰语',vi:'越南语',fil:'菲律宾语',
};
export function voiceLanguage(v:LibraryVoice){
 const key=v.language.split('-')[0].toLowerCase();
 return languageNames[key]||v.language;
}
export function isJimengPreset(v:LibraryVoice){return v.tags?.includes('即梦同款')===true;}
// Use explicit voice tags. A narrator reading children's books is not necessarily a child.
export function voiceAge(v:LibraryVoice):typeof voiceAges[number]{
  const band=voiceAges.find(age=>age===v.ageBand);
  if(band)return band;
  const tags=new Set(v.tags);
  if(tags.has('童声')||tags.has('儿童音'))return '儿童';
  if(tags.has('少年')||tags.has('少女'))return '少年/少女';
  if(tags.has('青年'))return '青年';
  if(tags.has('中年'))return '中年';
  if(['老年','奶奶','爷爷','婆婆'].some(t=>tags.has(t)))return '老年';
  return '未标注';
}
export function voiceUsage(v:LibraryVoice){
 const text=[v.category,v.description,...v.tags||[]].join(' ');
 const use:string[]=[];
 if(/口播|广告|商业|播报|短视频配音|品牌宣传/.test(text))use.push('口播');
 if(/解说|旁白|有声|配音解说|阅读|讲解|故事|纪录片/.test(text))use.push('解说旁白');
 if(/动漫|角色|演绎|剧集|影视|译制/.test(text))use.push('剧情演绎');
 if(/情绪|情感|治愈|多情感/.test(text))use.push('情感表达');
 return use;
}
export function voiceAvailable(v:LibraryVoice){return v.available&&v.priceConfigured&&v.generationReady;}
export function filterLibrary(voices:LibraryVoice[],filters:VoiceFilters,favorites?:Set<string>){
 const keyword=filters.keyword.trim().toLocaleLowerCase();
 return voices.filter(v=>{
   if(favorites&&!favorites.has(v.speakerId)||filters.onlyReady&&!voiceAvailable(v))return false;
   const age=voiceAge(v),gender=voiceGender(v),use=voiceUsage(v),language=voiceLanguage(v);
   if(filters.language&&language!==filters.language)return false;
   if(filters.age&&filters.age!==age||filters.gender&&filters.gender!==gender||filters.use&&!use.includes(filters.use))return false;
   return !keyword||[v.name,v.description,v.category,age,gender,language,v.speakerId,...use,...v.tags||[]].join(' ').toLocaleLowerCase().includes(keyword);
 }).sort((a,b)=>Number(voiceAvailable(b))-Number(voiceAvailable(a)));
}
