// Source: https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-language-support?lang=zh
// Only the synthesis language_code belongs here. Registration uses a separate numeric language.
const codes = 'af am ar as ast az be bg bn bs ca ceb ckb cs cy da de el en en-GB es es-MX et fa fi fil fr fuv gl gu ha he hi hr hu hy id ig is it ja jv ka kam kea kk km kn ko ky lb lg ln lo lt luo lv mi mk ml mn mr ms mt my ne nl no nso ny oc ory pa pl ps pt pt-BR ro ru sd sk sl sn sq sr sv sw ta te tg th tr uk umb ur uz vi wo xh yo yue zh zu'.split(' ');
const accents: Record<string,string> = {
  'zh-CN-x-beijing': '北京话',
  'zh-CN-x-changsha': '长沙话',
  'zh-CN-x-dongbei': '东北话',
  'zh-CN-x-henan': '河南话',
  'zh-CN-x-hubei': '湖北话',
  'zh-CN-x-kejia': '客家话',
  'zh-CN-x-minnan': '闽南语',
  'zh-CN-x-nanchang': '南昌话',
  'zh-CN-x-nanjing': '南京话',
  'zh-CN-x-shaanxi': '陕西话',
  'zh-CN-x-shandong': '山东话',
  'zh-CN-x-shanghai': '上海话',
  'zh-CN-x-sichuan': '四川话',
  'zh-CN-x-taiwan': '台湾口音',
  'zh-CN-x-tangshan': '唐山话',
  'zh-CN-x-tianjin': '天津话',
};
const core = ['zh','yue','en','en-GB','ja','ko','de','fr','es','ru','pt-BR','id','vi','th'];
const aligned = new Set(['auto',...Object.keys(accents),...'ar bn de el en en-GB es es-MX fil fr id it ja ko ms nl pl pt pt-BR ro ru th tr uk vi yue zh'.split(' ')]);
const synthesis = new Set(['auto',...codes,...Object.keys(accents)]);
export const isTts3Language = (value: unknown): value is string => typeof value === 'string' && synthesis.has(value);
export const tts3AlignmentAvailable = (value:string) => aligned.has(value);
const labels = new Intl.DisplayNames(['zh-CN'], {type:'language',languageDisplay:'standard'});
const titles: Record<string,string> = {fuv:'尼日利亚富拉语',zh:'普通话',yue:'粤语',en:'英语（美国）',es:'西班牙语（西班牙）',pt:'葡萄牙语（葡萄牙）',...accents};
export const tts3LanguageGroups = [
  {title:'常用语种', values:core},
  {title:'中文口音与方言', values:Object.keys(accents)},
  {title:'其他语种', values:codes.filter(code=>!core.includes(code))},
].map(({title, values})=>({title,options:values.map(code=>({code,label:titles[code] || labels.of(code) || code}))}));
