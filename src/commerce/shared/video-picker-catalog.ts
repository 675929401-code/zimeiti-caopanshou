// Aliases describe the same product. The server selects an eligible deployment
// for the actual inputs and freezes that exact model ID when quoting.
export const videoFamilyIcons = {
  Seedance:'/commerce-video-families/bytedance.svg',Wan:'/model-brands/wan.png',Kling:'/commerce-video-families/kling.svg',
  MiniMax:'/model-brands/minimax.svg',Grok:'/model-brands/xai.svg',Veo:'/model-brands/google-v2.svg',
  Omni:'/commerce-video-families/omni.svg',Magi:'/commerce-video-families/magi.svg',Muse:'/commerce-video-families/muse.svg',
} as const;
type Family=keyof typeof videoFamilyIcons;
export type UnavailableVideoChoice={
  id:string;displayName:string;memberPrice:string;readinessMessage:string;
  capabilities:{available:false};generationReady:false;modeCompatible:false;
};
export type VideoPickerProfile={name:string;family:Family;aliases:readonly string[];detail:string;tier:'中端'|'中高端'|'高端'};
export const videoPickerProfiles:readonly VideoPickerProfile[] = [
  {name:'Seedance-2.5',family:'Seedance',tier:'高端',aliases:['seedance-2-5','doubao-seedance-2-5-260628'],detail:'复杂运镜与精细商品展示'},
  {name:'Seedance-2.5-Flash',family:'Seedance',tier:'中高端',aliases:['seedance-2-5-flash','doubao-seedance-2-5-flash-261115'],detail:'快速制作商品短片'},
  {name:'Seedance-2.0',family:'Seedance',tier:'高端',aliases:['seedance-2','seedance2.0','doubao-seedance-2-0-260128'],detail:'多镜头叙事与商品演示'},
  {name:'Seedance-2.0-Fast',family:'Seedance',tier:'中高端',aliases:['seedance-2-fast','doubao-seedance-2-0-fast-260128','dreamina-seedance-2-0-fast'],detail:'日常短片与快速迭代'},
  {name:'Seedance-2.0-Mini',family:'Seedance',tier:'中端',aliases:['seedance-2-mini','dreamina-seedance-2-0-mini'],detail:'低成本试稿与素材初选'},
  {name:'HappyWan',family:'Wan',tier:'中高端',aliases:['happy-wan'],detail:'原片和成片分别按秒计费，单价相同'},
  {name:'HappyWan Prime',family:'Wan',tier:'高端',aliases:['happywan-prime','happy-wan-prime'],detail:'原片和成片分别按秒计费，原片单价为成片的 60%'},
  {name:'Wan 3.0',family:'Wan',tier:'中高端',aliases:['wan3.0-video'],detail:'商品展示与场景短片'},
  {name:'Wan 3.0 Prime',family:'Wan',tier:'高端',aliases:['wan3.0-video-prime'],detail:'精细场景与人物表演'},
  {name:'Kling 4.0',family:'Kling',tier:'高端',aliases:['kling-4.0','kling-v4','kling-v4-0','kling-video-v4'],detail:'动态镜头与人物动作'},
  {name:'MiniMax H3',family:'MiniMax',tier:'中高端',aliases:['minimax-h3','minimax-h3 2k','minimax-h3 768p'],detail:'商品演示与运动画面'},
  {name:'Grok Imagine 1.5',family:'Grok',tier:'中端',aliases:['grok-imagine-video-1.5'],detail:'商品创意短片'},
  {name:'Veo 3.1',family:'Veo',tier:'高端',aliases:['veo_3_1','veo_quan','veo_3_1_t2v','veo_3_1_i2v_s','veo_3_1_r2v','veo_3_1-fl','veo_3_1-components'],detail:'画面质感与叙事镜头'},
  {name:'Veo 3.1 Fast',family:'Veo',tier:'中高端',aliases:['veo_fast','veo_3_1_i2v_s_fast_fl','veo_3_1_t2v_fast','veo_3_1_r2v_fast'],detail:'快速生成与镜头试拍'},
  {name:'Veo 3.1 Lite',family:'Veo',tier:'中端',aliases:['veo_lite','veo_3_1_i2v_lite','veo_3_1_t2v_lite','veo_3_1_interpolation_lite'],detail:'短镜头与创意试稿'},
  {name:'Omni',family:'Omni',tier:'高端',aliases:[],detail:'人物与商品展示'},
  {name:'Omni Flash 1.2',family:'Omni',tier:'中高端',aliases:['omni_flash-1.2','omni-1.2-flash'],detail:'快速制作多种时长的短片'},
  {name:'Magi-2',family:'Magi',tier:'中端',aliases:['magi-2-times'],detail:'商品图与文字生成视频'},
  {name:'Muse Video',family:'Muse',tier:'中端',aliases:['muse-video'],detail:'场景和商品演示'},
];
export function videoPickerProfile(identity:string) {
  const key=identity.trim().toLowerCase()
    .replace(/^seedance-2-([05])(-mini|-fast|-flash)?-(?:480p|720p|1080p)-i2v$/,'seedance-2.$1$2')
    .replace(/^seedance2\.([05])(-mini|-fast|-flash)?-(?:480p|720p|1080p)-按秒$/,'seedance-2.$1$2');
  return videoPickerProfiles.find(profile=>profile.name.toLowerCase()===key||profile.aliases.includes(key));
}
export function memberModelTitle(name:string,modelName?:string) {
  // Display names only. Routing, billing and capability checks retain the pool ID.
  const short=name.replace(/\s*[（(][^()（）]*[)）]/gu,'').replace(/豆包\s*[-·｜|]?\s*/gu,'').trim();
  const bare=short.replace(/(?:\s*[·｜|]\s*(?:渠道\s*[A-Z0-9]*|高瑞|(?:高端|专属)渠道|ToAPIs|Secure Skill|G\d+|火山方舟|智创)|\s*[（(](?:官方直连|中转|渠道\s*[A-Z])[)）])/gi,'')
    .replace(/\s*·\s*(?:视频生成|图生视频|文生视频|多图参考|视频编辑|首帧.*|\d+秒|\d+[pP](?:\/\d+[pP])?|高级|经济|进阶|标准|旗舰)(?=\s*·|$)/g,'').trim();
  return videoPickerProfile(modelName||'')?.name||videoPickerProfile(bare)?.name||bare||(/seedream/i.test(modelName||'')?'Seedream':'默认模型');
}
export function imageModelIcon(name:string) {
  return /seedream|豆包/i.test(name)?'/model-brands/doubao.svg':/banana|gemini/i.test(name)?'/model-brands/google-v2.svg'
    :/gpt/i.test(name)?'/model-brands/openai-v2.svg':/grok/i.test(name)?'/model-brands/xai.svg':'/model-brands/generic.svg';
}
export function yuanRate(amount:number) {
  return '¥'+amount.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:8,useGrouping:false});
}

/** Only the gateway's verified source-rate contract may affect the display. */
export function inputVideoRateFactor(capabilities:Record<string,unknown>){
  const factor=capabilities.inputVideoPriceFactor;
  return capabilities.happyWanReference===true&&capabilities.billsInputVideoSeconds===true&&(factor===1||factor===0.6)?factor:undefined;
}

/** Member rates are denominated in CNY. Supplier costs stay on the server. */
export type MemberVideoBilling = {
  unit: 'per_use' | 'output_second' | 'token';
  unitPrice?: number;
  inputVideoPriceFactor?: number;
  tokenRate?: number;
  resolutionPrices?: Record<string, number>;
  tokenPricing?: { salePricesPerMillion: Record<string, number>; priceVersion: string };
};
export function memberVideoBillingText(billing:MemberVideoBilling|undefined,resolution:string) {
  if(!billing)return '';
  if(billing.unit==='token')return billing.tokenRate?yuanRate(billing.tokenRate)+'/百万 Token':'按实际 Token 计费';
  const rate=billing.resolutionPrices?billing.resolutionPrices[resolution.toLowerCase()]:billing.unitPrice;
  const unit=billing.unit==='per_use'?'次':'秒';
  if(typeof rate!=='number'||!Number.isFinite(rate)||rate<0)return '按'+unit+'计费';
  if(billing.unit==='output_second'&&billing.inputVideoPriceFactor===0.6)
    return '成片 '+yuanRate(rate)+'/秒 · 原片 '+yuanRate(rate*0.6)+'/秒';
  if(billing.unit==='output_second'&&billing.inputVideoPriceFactor===1)return '原片和成片各 '+yuanRate(rate)+'/秒';
  return yuanRate(rate)+'/'+unit;
}
