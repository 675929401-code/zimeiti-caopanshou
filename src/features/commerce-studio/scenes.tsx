'use client';
import { useEffect, useRef } from 'react';
import { PanelLeftClose } from 'lucide-react';
import { IMAGE_SKILLS, type HomeImageSkill } from '@/commerce/components/commerce-agent/catalog';
import type {DirectorNavCard} from '@/commerce/components/commerce-agent/director-nav';
import { imageKeys, groupKeys, imagePath } from './routes';
import {directorCardPath,studioVideoMenu} from './scene-storyboards';
import { observedImage } from '@/commerce/components/commerce-agent/reference-ui';
import {directoryCategory} from '@/commerce/shared/card-directory';
const imageSidebar:Record<string,{category:string;description:string}>={
  "脸部三视图":{category:"人物",description:"生成正脸、侧脸、半侧脸参考"},
  "人物四视图":{category:"人物",description:"生成全身三视角与脸部特写"},
  "模特换脸":{category:"人物",description:"一键替换面部与发型"},
  "人脸融合":{category:"人物",description:"融合两张人脸生成全新虚拟头像资产"},
  "服装上身":{category:"商品",description:"替换模特身上的服装衣物"},
  "商品使用":{category:"商品",description:"生成真人试用与使用场景"},
  "商品白底图":{category:"商品",description:"生成高级白底商品图与多角度资产"},
  "服装改款":{category:"商品",description:"替换服装的面料、印花等"},
  "人物入景":{category:"场景",description:"替换模特图背景"},
  "人物真人感":{category:"增强",description:"AI虚拟人添加真实感"},
  "图片精修":{category:"增强",description:"修复画质、光影和清晰度"}
};
const sectionRoute=(category:string)=>groupKeys[category]||groupKeys[Object.keys(groupKeys).find(name=>directoryCategory('',name)===category)||''];
type Props={embedded?:boolean;image:boolean;imageSkills:readonly HomeImageSkill[];cards:DirectorNavCard[];active:string;group:string;collapse:()=>void;go:(url:string)=>void;error:string;retry:()=>void};
export function StudioScenes({image,imageSkills,embedded,cards,active,group,collapse,go,error,retry}:Props) {
  const root=useRef<HTMLElement>(null);
  const items=image?imageSkills.filter(s=>imageKeys[s.id]).map(s=>{
    const baselineName=IMAGE_SKILLS.find(item=>item.id===s.id)?.name||s.name;
    const reference=observedImage(baselineName),display=imageSidebar[baselineName];
    return {key:s.id,name:s.name,description:s.displayOverrides?.description?s.description:display?.description||reference?.description||s.description,
      category:s.displayOverrides?.category?s.category:display?.category||reference?.category||s.category,icon:s.cardIcon||reference?.icon};
  }):studioVideoMenu(cards);
  const categories=[...new Set(items.map(c=>c.category))];
  useEffect(()=>{
    if(!active||group)return;
    const list=root.current?.querySelector<HTMLElement>(':scope > div');
    const selected=list?.querySelector<HTMLElement>('button[aria-current="page"]');
    if(!list||!selected)return;
    const frame=list.getBoundingClientRect(),row=selected.getBoundingClientRect();
    // Centre deep links and restored cards, without moving a visible row
    // under the pointer or scrolling the rest of the workspace.
    if(row.top<frame.top||row.bottom>frame.bottom){
      list.scrollTop+=(row.top+row.bottom-frame.top-frame.bottom)/2;
    }
  },[active,group,items.length]);
  useEffect(()=>{if(group)root.current?.querySelector('[data-group="'+CSS.escape(group)+'"]')?.scrollIntoView({block:'nearest'});},[group,items.length]);
  return <aside className="cs-scenes-nav" ref={root} aria-label={image?'图片工具':'视频场景'}>{!embedded&&<header><h2>{image?'图片':'视频'}</h2><button title="收起场景栏" onClick={collapse}><PanelLeftClose size={18}/></button></header>}<div>{!image&&error&&<p>{error} <button onClick={retry}>重试</button></p>}
    {categories.map(category=><section key={category} data-group={image?groupKeys[category]:sectionRoute(category)}><h3>{category}</h3>{items.filter(c=>c.category===category).map(c=><button key={c.key} aria-current={c.key===active?'page':undefined} onClick={()=>go(image?imagePath+'?tool='+imageKeys[c.key]:directorCardPath(c.key))}><img width={28} height={28} src={c.icon||'/commerce/reference/director-custom.png'} alt="" decoding="async" onError={event=>{const img=event.currentTarget;if(!img.src.endsWith('/commerce/reference/director-custom.png'))img.src='/commerce/reference/director-custom.png';}}/><span title={c.name}><b>{c.name}</b><small title={c.description}>{!image&&'pendingActivation' in c&&c.pendingActivation?'待启用 · ':''}{c.description}</small></span></button>)}</section>)}</div></aside>;
}
