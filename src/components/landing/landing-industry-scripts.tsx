import Image from "next/image";
import { Check, Copy, Layers3, Target, Video } from "lucide-react";
import { useState } from "react";
import commutePhoto from "@/assets/landing/editorial/case-commute.webp";
import kidsPhoto from "@/assets/landing/editorial/case-kids.webp";
import deskPhoto from "@/assets/landing/editorial/case-desk.webp";

const examples = [
  {
    id: "commute",
    aim: "用全身和腰线两个画面，讲清楚一套通勤穿搭的比例。",
    industry: "通勤穿搭",
    title: "短外套配高腰裤，通勤怎么穿？",
    photo: commutePhoto,
    photoAlt: "穿酒红短外套和高腰西裤的女性拎着通勤包走在浅色石材廊道里",
    caption: "全身参考 · 让衣摆、裤腰和鞋子同时入镜",
    beats: [
      { label: "开场", line: "通勤想穿得利落，试试短外套配高腰裤。", shot: "正面全身定机位，从肩线拍到鞋。" },
      { label: "讲解", line: "把针织内搭收进裤腰，让外套下摆靠近腰线。米白和灰色打底，用一件酒红外套提点颜色。", shot: "切到腰部，拍内搭收进裤腰，再给外套材质一个近景。" },
      { label: "结尾", line: "最后拎上一个简单的包，走两步看看裤脚和鞋子搭不搭。", shot: "跟拍两三步，留一个能看清鞋和裤长的全身镜头。" },
    ],
  },
  {
    id: "kids",
    aim: "让家长看到衣服穿起来能不能跑跳、外层好不好脱。",
    industry: "儿童穿搭",
    title: "去公园玩，孩子怎么穿？",
    photo: kidsPhoto,
    photoAlt: "小朋友穿浅绿外套和牛仔背带裤，在公园小路上迈过一根树枝",
    caption: "户外参考 · 用迈步动作展示穿搭",
    beats: [
      { label: "开场", line: "周末去公园，先按孩子会怎么玩来搭衣服。", shot: "从低一点的机位拍小朋友迈步进画。" },
      { label: "讲解", line: "棉 T 恤打底，配稍微宽松一点的背带裤，再带一件轻外套。跑热了能脱，坐下和抬腿都方便。", shot: "拍外套敞开时的内搭，再从侧面拍一次抬腿。" },
      { label: "结尾", line: "出发前让孩子自己走几步、蹲一下，舒服了再出门。", shot: "用一个全身镜头拍走路和蹲下的动作。" },
    ],
  },
  {
    id: "desk",
    aim: "用同一机位比较前后，讲清楚桌面空间是怎么省出来的。",
    industry: "桌面改造",
    title: "小桌面，怎么腾出写字区？",
    photo: deskPhoto,
    photoAlt: "木桌左侧留出写字空间，右侧放笔记本支架，一只手把线贴向桌沿",
    caption: "俯拍参考 · 写字区留白，电线沿桌边走",
    beats: [
      { label: "开场", line: "小桌子总是挤，先看看中间是不是被电脑和线占满了。", shot: "固定俯拍机位，先录下改造前的桌面。" },
      { label: "讲解", line: "电脑抬高一点，台灯和笔移到手不常用的一侧。电线顺着桌沿固定，中间就能摊开本子。", shot: "给支架和理线夹各一个近景，再回到俯拍。" },
      { label: "结尾", line: "把本子放上去试写一行。手肘放得下，这块空间才真的好用。", shot: "同机位拍改造后，对比手肘和本子的位置。" },
    ],
  },
] as const;

const caseBenefits = [
  { Icon: Target, title: "选题来自真实问题", text: "从用户关心的事出发，明确视频要回答什么。" },
  { Icon: Video, title: "口播对应具体镜头", text: "每段写清楚要说什么、现场要拍到什么。" },
  { Icon: Layers3, title: "下一条接着做", text: "脚本、素材和成片留在项目里，下一次可以复用。" },
] as const;

export function LandingIndustryScripts() {
  const [selected, setSelected] = useState(0);
  const [copyResult, setCopyResult] = useState<{ id: string; success: boolean }>();
  const example = examples[selected];

  async function copyScript() {
    try {
      await navigator.clipboard.writeText(example.beats.map(beat => beat.line).join("\n\n"));
      setCopyResult({ id: example.id, success: true });
    } catch {
      setCopyResult({ id: example.id, success: false });
    }
  }

  const copied = copyResult?.id === example.id && copyResult.success;
  const copyFailed = copyResult?.id === example.id && !copyResult.success;

  return (
    <section className="swh-section swh-industry-scripts" id="swh-industry-scripts"
      aria-labelledby="swh-industry-title" data-swh-reveal data-swh-panel>
      <span id="swh-value" className="swh-case-anchor" aria-hidden="true" />
      <div className="swh-section-heading swh-heading-row swh-case-heading">
        <div>
          <p>制作案例</p>
          <h2 id="swh-industry-title">一个用户问题，<span className="swh-section-emphasis">怎么变成能拍的视频？</span></h2>
        </div>
        <div className="swh-industry-switcher" role="group" aria-label="选择案例行业">
          {examples.map(({ id, industry }, index) => (
            <button type="button" key={id} aria-pressed={selected === index}
              onClick={() => { setSelected(index); setCopyResult(undefined); }}>
              {industry}
            </button>
          ))}
        </div>
      </div>
      <div className="swh-industry-card">
        <div className="swh-case-visual">
          <figure className="swh-case-photo">
            <Image key={example.id} src={example.photo} alt={example.photoAlt} placeholder="blur"
              sizes="(max-width: 960px) 90vw, (max-width: 1520px) 43vw, 650px" />
            <figcaption>{example.caption}</figcaption>
          </figure>
          <div className="swh-industry-aim">
            <strong>这条视频要解决什么</strong>
            <p>{example.aim}</p>
          </div>
        </div>
        <article className="swh-industry-draft" aria-labelledby="swh-industry-draft-title">
          <div className="swh-industry-draft-heading">
            <h3 id="swh-industry-draft-title">{example.title}</h3>
            <button type="button" className="swh-industry-copy" onClick={copyScript}>
              {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {copied ? "已复制" : copyFailed ? "重试复制" : "复制口播"}
            </button>
          </div>
          <ol className="swh-case-beats" aria-label="口播与对应镜头">
            {example.beats.map(beat => (
              <li key={beat.label}>
                <span>{beat.label}</span>
                <div>
                  <p>{beat.line}</p>
                  <p className="swh-case-direction"><Video size={15} aria-hidden="true" /><span>{beat.shot}</span></p>
                </div>
              </li>
            ))}
          </ol>
          <span className="swh-industry-copy-status" role="status">
            {copyResult?.id === example.id && (copyResult.success ? "口播正文已复制。" : "复制未成功，请选中正文复制。")}
          </span>
        </article>
      </div>
      <ul className="swh-case-benefits" aria-label="同一项目如何延续">
        {caseBenefits.map(({ Icon, title, text }) => (
          <li key={title}>
            <Icon size={19} aria-hidden="true" />
            <div><strong>{title}</strong><p>{text}</p></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
