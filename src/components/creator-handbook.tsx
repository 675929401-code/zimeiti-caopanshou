"use client";
import {useState} from 'react';
import {ArrowLeft,ArrowRight,BookOpen,Check,Copy} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {toast} from 'sonner';
import {BIP_STEPS} from '@/lib/business-ip/catalog';
import {PUBLISH_AGENT} from '@/lib/business-ip/creator';
import css from './creator-handbook.module.css';

const lessons=[
 {nav:'找方向',title:'先想想，下周还能拍到什么？',image:'start',alt:'在商业IP定位里填写手头条件，选择先看方向和第一题',
  copy:'我养了一只叫栗子的猫，不想露脸，每周只有两小时。家里经常能拍到窗台、纸箱和猫窝。想让同样住小房子的养猫人愿意接着看。请帮我定一个方向和第一题。',
  body:'“想做宠物号”还没说清观众为什么要看。把时间、出镜意愿和反复拍得到的东西告诉定位助手。比如栗子总有自己的主意，你就可以拍“小家里给猫做的选择，最后它怎么选”。',
  check:'把方向念给朋友听。如果他能猜出你下一条会拍什么，就可以往下走。',id:BIP_STEPS[0].id},
 {nav:'做主页',title:'让第一次点进来的人认得你',image:'home',alt:'双猫账号的头像和横向背景提示词示例',
  body:'昵称帮人记住主角，简介说清关注后能看到什么。比如“栗子的窗台日记”，配一句“我来布置小家，栗子负责挑地方”。头像让人一眼认出栗子，背景才交代窗台和猫窝的关系。',
  copy:'我想保留“栗子”，只拍猫，不露脸。给我一个好念的昵称、一句简介和三条置顶。头像要圆裁后还能认出来，主页背景要给昵称留空，两张图分别写提示词。',
  check:'把图放回手机预览。猫耳有没有被切掉？昵称会不会正好压住猫脸？',id:BIP_STEPS[1].id},
 {nav:'选一题',title:'从三段素材里，找一个有答案的问题',image:'topic',alt:'有动作才优先拍纸箱，文末可选一题写成稿',
  body:'纸箱、新窝和窗台是三个物件。把位置一换，栗子怎么选？这才是能让人看到结尾的问题。看同类账号时，先分清你亲眼看到的动作和自己猜的原因。',
  copy:'我有栗子睡纸箱、新窝空着、换位置后它睡在新窝里的素材。观众最想确认哪件事？只选一题，给我能拍的开头、经过和结尾。',
  check:'只有标题截图，就让对标助手分析标题。没有看过视频，先别借用别人对镜头和完播的判断。',id:BIP_STEPS[3].id,other:BIP_STEPS[2].id},
 {nav:'改成口播',title:'把最意外的变化放在第一句',image:'draft',alt:'成稿下方可将这一版交给标题封面助手',
  body:'“今天聊聊猫窝”听不出发生了什么。换成“我差点把新猫窝退了”，观众自然想追问为什么。把试着挪位置的过程讲清，再用栗子睡着的画面收尾。',
  copy:'按这一题写一段能直接念的口播。保留“我差点把新猫窝退了”。只观察了一次，别说猫都这样，也不要带货。只给净稿。',
  check:'念一遍，哪句不像自己就只改那句。选好稿后点「用这版做标题和封面」，先看一眼引用的原文。',id:BIP_STEPS[4].id},
 {nav:'发作品',title:'标题留个问题，封面拿出证据',image:'publish',alt:'发布资料按标题、描述、封面大字和搜索问法逐项展示',
  body:'标题可以问“猫窝和纸箱换个位置，栗子还睡纸箱吗？”封面截它在窗边睡着的一帧，配“换个地方呢？”描述补上你为什么想退货。让三处各讲一件事。',
  copy:'请按定稿写发布标题、作品描述、搜索问法和话题。优先选实拍帧，另给无字底图提示词和叠字位置。没有证据的原因不要写进标题。',
  check:'分项复制到发布页。点「存入作品」保存方案。发布后进「作品档案」，在「存入内容」里补一版「实际发布」。',id:PUBLISH_AGENT},
 {nav:'看数据',title:'先留快照，再决定下一条改什么',image:'review',alt:'运营数据复盘中核对单条播放和转发，区分观察与判断',
  body:'发了 20 分钟，80 次播放、2 次转发，先别急着删。等到和以往作品相同的发布时长再比。举个算例，2,000 播放、40 转发是每千播 20 次转发。它说明有人愿意分享，原因还要看评论。',
  copy:'这条发了 2 小时，没投流。播放 2000，转发 40，片长 30 秒，平均观看 15 秒，完播率 21%。实际第一句是“我差点把新猫窝退了”。先说还不能判断什么，下一条只改一处，什么时候回来对比？',
  check:'在「作品档案」里记录效果，换对话后勾选实发稿和两次记录，加入草稿再复盘。截图可对照原图标点读曲线。示例数据仅用于练习。',id:BIP_STEPS[6].id,other:BIP_STEPS[5].id}
];
export function CreatorHandbook({available,openCard}:{available:string[];openCard:(id:string)=>void}){
 const [open,setOpen]=useState(false);
 const [step,setStep]=useState(0);
 const [copied,setCopied]=useState(-1);
 const lesson=lessons[step];
 function select(i:number){setStep(i);setCopied(-1)}
 async function copy(){
  try{await navigator.clipboard.writeText(lesson.copy);setCopied(step)}
  catch{toast.error('请选中示例文字复制')}
 }
 function start(id:string){setOpen(false);openCard(id)}
 return <>
 <div className={css.strip}>
  <button type="button" onClick={()=>{select(0);setOpen(true)}}><BookOpen size={19}/>IP 定位使用教程 <span>跟着栗子，从第一条视频做到下一次选题</span><ArrowRight size={17}/></button>
  <div>{[3,5].map(i=><button type="button" key={i} onClick={()=>{select(i);setOpen(true)}}>{i===3?'已有选题':'已经发布'}</button>)}</div>
 </div>
 <Dialog open={open} onOpenChange={setOpen}><DialogContent className={css.reader}>
  <header><DialogTitle>从第一条视频到下一次选题</DialogTitle>
   <DialogDescription>用一只猫和一个新窝走一遍。按自己的进度，选一步开始。</DialogDescription></header>
  <nav aria-label="教程章节">{lessons.map(({nav},i)=><button type="button" aria-current={step===i?'step':undefined} key={nav} onClick={()=>select(i)}><span>0{i+1}</span>{nav}</button>)}</nav>
  <div className={css.chapter} key={step}>
   <article><h3>{lesson.title}</h3><p>{lesson.body}</p>
    <div className={css.sample}><div><strong>试着这样说</strong><button type="button" onClick={()=>void copy()}>{copied===step?<Check size={15}/>:<Copy size={15}/>}{copied===step?'已复制':'复制示例'}</button></div><p>{lesson.copy}</p></div>
    <p className={css.check}>{lesson.check}</p>
   </article>
   <figure><a href={'/ip-guide/'+lesson.image+'.jpg'} target="_blank" rel="noreferrer" aria-label="在新窗口查看示例原图"><img width={840} src={'/ip-guide/'+lesson.image+'.jpg'} alt={lesson.alt}/></a><figcaption>{lesson.alt} · 点图放大</figcaption></figure>
  </div>
  <footer>
   <button type="button" disabled={!step} onClick={()=>select(step-1)}><ArrowLeft size={16}/>上一步</button>
   <div>{[lesson.other,lesson.id].map(id=>id&&available.includes(id)&&<button type="button" key={id} onClick={()=>start(id)}>打开{BIP_STEPS.find(x=>x.id===id)?.name||'SEO标题封面制作'}</button>)}
   <button type="button" className={css.primary} onClick={()=>select(step===lessons.length-1?2:step+1)}>{step===lessons.length-1?'再选一题':'下一步'}<ArrowRight size={16}/></button></div>
  </footer>
 </DialogContent></Dialog></>
}
