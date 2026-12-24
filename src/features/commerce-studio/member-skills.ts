import {showCommerceTool} from '@/commerce/shared/commerce-scope';
import catalog from './member-skill-catalog.json';

export type MemberSkill = { id:string; name:string; description:string; detail?:string; category?:string; sort?:number; referenceVersion?:string; expertId?:string; icon?:string; route?:string; instruction?:string };
export const builtinSkills:MemberSkill[]=catalog;
export const commerceSkills=builtinSkills.filter(skill=>showCommerceTool(skill.id));
export type MemberExpert={id:string;name:string;description:string;skills:string[];custom?:boolean};
export const expertCatalog:MemberExpert[]=[
  {id:'expert-dubbing',name:'音视频配音专家',description:'调整口播、音色和字幕，为视频配音或分离音轨。',skills:['video-voiceover','video-dub','audio-separation','speech-correction','voice-localize','captions']},
  {id:'expert-detail',name:'商品详情图专家',description:'从商品实拍图出发，安排主图、使用场景和详情页。',skills:['detail-set']},
  {id:'expert-document',name:'文档处理专家',description:'提取 PDF 文字，整理表格、文稿与演示文档。',skills:['pdf-ocr','pdf-tools','word-tools','markdown-docx','spreadsheets','slides']},
];
export type ExpertLibrary={custom:MemberExpert[];installed:string[]};
export type SkillLibrary={experts?:ExpertLibrary;custom:MemberSkill[];installed:string[];stats?:Record<string,{installs:number;opens:number}>};
