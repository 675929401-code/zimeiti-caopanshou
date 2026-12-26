'use client';

import {useEffect, useRef, useState} from 'react';
import {directorScenes,isDirectorScene} from '../../shared/director-scenarios';
import {Pause, Play} from 'lucide-react';
import {chooseOpening,selectedOpening,spokenOpenings} from '../../shared/director-openings';
import './video-story-start.css';

const shortLabels:Record<string,string>={
 '摊主第一人称，来一桩荒唐交换':'摊主荒唐交换',
 '一声叫卖，整条街突然停下':'叫卖声响全街停',
 '贵客拿小事当大典':'贵客小事大办',
 '两个人演完一场买卖':'双人演买卖',
 '从商品细节带出误会':'商品引发误会',
 '从商品细节闹出误会':'商品引发误会',
 '掌柜一句话让全场安静':'掌柜一句镇场',
};
function openingLabel(text:string){
 if(shortLabels[text])return shortLabels[text];
 const phrase=text.split(/[，。！？、；]/)[0];
 return text.length>8&&phrase.length>=4&&phrase.length<=8?phrase:text;
}

const dramaOpenings=['从一句误会开始','让两人各有打算','从一件道具切入','先见结果再回溯','用动作代替解释','让最后一句翻转'];
export function storyCard(key?:string,name?:string){
  return /^(?:drama-|dialogue-drama$)/.test(key||'')||/短剧|情绪短片|温情逆袭剧/.test(name||'');
}
export function DirectorWelcome({prompt,disabled,fill,guide,suggestions,story}:{story?:boolean;prompt:string;disabled:boolean;fill:(text:string)=>void;guide?:string;suggestions?:string[]}){
 const choices=suggestions?.length?suggestions:story?dramaOpenings:spokenOpenings;
 const opening=selectedOpening(prompt,choices);
 const welcome=guide?.trim()||'你想创作一条什么视频？';
 const split=welcome.search(/[？?。！]/);
 const title=split>0&&split<25?welcome.slice(0,split+1):welcome.length>25?'你想拍什么？':welcome;
 const detail=welcome.startsWith(title)?welcome.slice(title.length).trim():welcome;
 return <div className="vs-welcome">
  <svg viewBox="0 0 104 62" width="100" height="60" aria-hidden="true" fill="currentColor">
   <ellipse cx="52" cy="37" rx="47" ry="12" stroke="currentColor" strokeWidth="6" fill="none"/>
   <rect x="20" y="7" width="64" height="49" rx="8" fill="var(--cb-fill)"/>
   {[19,31,43].map(y=><g key={y}><circle cx="34" cy={y} r="4"/><rect x="42" y={y-2.5} width={y===43?14:25} height="5" rx="2.5"/></g>)}
   <circle cx="79" cy="47" r="13" fill="var(--cb-fill)"/><path d="M76 41v12l9-6zM84 0l2 4 4 2-4 2-2 4-2-4-4-2 4-2z"/>
  </svg>
  <div className="vs-question"><h2>{title}</h2>{detail&&<p>{detail}</p>}</div>
  <div className="vs-examples" role="group" aria-label="选择开场方式">
   {choices.map(text=>{
    const value=chooseOpening(prompt,text,choices);
    return <button type="button" key={text} title={text} aria-label={text} aria-pressed={opening===text}
      disabled={disabled||value.length>8000} onClick={()=>fill(value)}>{openingLabel(text)}</button>;
   })}
  </div>
 </div>;
}

const examples:Record<string,[string,string]>={
 'turn-product':['适合服饰鞋包、家居日用、食品饮料、数码家电等实物商品','给编导一张商品图，说说顾客容易误会什么。用商品细节揭开误会，结尾再看一次开场的动作。'],
 'turn-store':['适合餐饮、零售、美业和社区服务等实体门店','说说客人在门外看到了什么，进店后能体验什么。提供门头或服务现场的照片，方便安排到店路线。'],
 'turn-proof':['适合实物对比、现场试用和常见疑问验证','说清谁质疑了哪一点、现场能验证什么。保持相同条件，让质疑者亲手试过后再作决定。']
};
type StoryProps={onBreakdown?:(mode:'original'|'shots')=>void;scene?:string;name?:string;description?:string;director?:boolean;cardKey?:string;icon?:string;guide?:string;suggestions?:string[]};

const samples:Record<string,{title:string;steps:[string,string,string]}> = {
 'period-deadpan-selling':{title:'掌柜，借我一阵风',steps:[
   '书生捧着空匣子冲进铺子。“掌柜的，买三两风，急用！”',
   '掌柜一本正经地过秤，往匣子里放了一把竹骨折扇。镜头跟着拇指，拍清扇面展开。',
   '书生一扇，账页翻飞。掌柜按住账本。“轻点儿，你买的是微风。”',
 ]},
 'alien-tutor':{title:'外星人第一次用保温杯',steps:[
   '外星学员举起杯子。“地球人用这个给水加热？”',
   '老师画出杯壁剖面，指着中间的隔层。“它能让热量跑得慢一些。”',
   '学员把杯盖拧好，在笔记上划掉“加热器”，改写成“热水的外套”。',
 ]},
 'turn-product':{title:'口袋里的一只购物袋',steps:[
   '朋友指着收银台上满满一筐东西。“你连袋子都没带？”',
   '她从口袋拿出巴掌大的小包，翻开内兜，展开成购物袋。',
   '两人走出店门，朋友回头又买了一个“小包”。',
 ]},
 'turn-store':{title:'门口的队伍去哪了',steps:[
   '镜头跟着路人，透过面馆玻璃看进去，大堂空着几张桌。',
   '顺着出餐铃声拐进侧门，才看见大家围着明档看师傅扯面。',
   '刚才说要打包的客人坐到窗口。“给我留这个位置。”',
 ]},
 'turn-proof':{title:'杯子倒过来也行吗',steps:[
   '同事把纸巾铺在桌上，递过一只装了水的杯子。',
   '一个连续镜头拍下拧紧、倒置、放回桌面的全过程。',
   '让同事自己拿起纸巾对着光看，镜头留下真实的测试结果。',
 ]},
};
function DirectorExample({scene,cardKey,name,description,icon,guide,suggestions,onBreakdown}:StoryProps){
 const task=isDirectorScene(scene)?directorScenes[scene]:undefined;
 const about=scene?examples[scene]:undefined;
 const sample=samples[cardKey||'']||samples[scene||''];
 const title=name||task?.name||'通用编导';
 const guidance=task?.question||guide;
 if(cardKey==='source-replay'||cardKey==='creative-remake'||cardKey==='comic-reveal'){
   const replay=cardKey==='source-replay';
   const heading=replay?'保留原片的剧情、台词和运镜节奏':cardKey==='creative-remake'?'借用原片创意，重新设计故事和商品卖点':'用一场生活误会讲清商品的用法';
   return <section className="vs-director-example" aria-label={title+'参考示例'}>
    <article><h2>{heading}</h2><p>{guide||description}</p>
     {cardKey!=='comic-reveal'&&onBreakdown&&<div className="vs-examples">
      <button type="button" onClick={()=>onBreakdown(replay?'shots':'original')}>从视频拆解开始</button>
     </div>}
    </article>
   </section>;
 }
 // A scene with no example gets the video demo. Never invent a sales
 // exercise for a dialogue, story or personal diary.
 if(!sample&&!about&&!task?.fields.length&&!guidance){
   return <VideoExample description="上传素材，用「超级编导」编写脚本，再应用到视频制作。" />;
 }
 const steps=sample?.steps||[
   guidance||description||'说说主角、场景和想拍的关键动作。',
   task?.fields.length?'按'+task.fields.join('、')+'的顺序提供素材。':suggestions?.[0]||'添加需要引用的场景或物品，用 @ 指明每位角色的身份和动作。',
   about?.[1]||suggestions?.[1]||(storyCard(cardKey,title)?'两个人同时伸手去拿最后一把伞，又都缩回了手。让观众从一句话里明白他们的关系。':'请按我选的时长分镜，把画面动作和声音分开写。'),
 ];
 return <section className="vs-director-example" aria-label={title+'参考示例'}>
   <article>
     <header>{icon&&<img src={icon} width={48} height={48} alt=""/>}<div><h2>{title}</h2><p>{about?.[0]||description||'根据参考素材安排脚本与镜头'}</p></div></header>
     <div className="vs-sample"><small>{sample?'脚本示例':'创作提示'}</small>
       <h3>{sample?.title||'从一个具体场景开始'}</h3>
       <ol>{steps.map((step,i)=><li key={i}><b>{(sample?['开场','展示','收尾']:['主题','素材','示例'])[i]}</b><p>{step}</p></li>)}</ol>
     </div>
   </article>
 </section>;
}
export function VideoStoryStart(props:StoryProps){
 return props.director?<DirectorExample {...props}/>:<VideoExample {...props}/>;
}
function VideoExample({scene,name,description}:StoryProps){
 const video=useRef<HTMLVideoElement>(null);
 const [playing,setPlaying]=useState(false);
 const [source,setSource]=useState<'webm'|'mp4'|'poster'>('webm');
 const example=scene?examples[scene]:undefined;
 useEffect(()=>{
   const el=video.current;
   if(!el)return;
   const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
   function sync(){
     if(motion.matches)el?.pause();
     else void el?.play().catch(()=>setPlaying(false));
   }
   sync();motion.addEventListener('change',sync);
   return ()=>motion.removeEventListener('change',sync);
 },[source]);
 return <div className="cs-video-example vs-view">
  <h2>{example?.[0]||name||'视频创作'}</h2>
  <p>{example?.[1]||description||'选择左侧编导一起写脚本，或直接输入视频提示词。'}</p>
  <div className="vs-reel">
   {source==='poster'?<img className="vs-standby" src="/commerce/creation-standby.webp" width={1320} height={742} alt=""/>:
    <video key={source} ref={video} className="vs-standby" src={source==='webm'?'/commerce/video-creation-preview.webm':'/commerce/video-creation-example.mp4'} poster="/commerce/creation-standby.webp"
      aria-hidden="true" muted loop playsInline disablePictureInPicture preload="metadata"
      onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>{setPlaying(false);setSource(source==='webm'?'mp4':'poster');}}/>}
   {source!=='poster'&&<button type="button" aria-label={playing?'暂停示例':'播放示例'} onClick={()=>{
      if(playing)video.current?.pause();
      else void video.current?.play().catch(()=>setPlaying(false));
    }}>{playing?<Pause size={14}/>:<Play size={14}/>}</button>}
  </div>
 </div>;
}
