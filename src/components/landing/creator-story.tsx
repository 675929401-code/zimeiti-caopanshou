"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import afterPosting from "@/assets/landing/editorial/creator-after-posting.webp";
import presenter from "@/assets/landing/editorial/method-presenter.webp";
import sleepySmall from "@/assets/landing/editorial/cat-pretends-832.webp";
import sleepy from "@/assets/landing/editorial/cat-pretends-1600.webp";
import sleepyLarge from "@/assets/landing/editorial/cat-pretends-4k.webp";
import curiousSmall from "@/assets/landing/editorial/cat-can-pop-832.webp";
import curious from "@/assets/landing/editorial/cat-can-pop-1600.webp";
import curiousLarge from "@/assets/landing/editorial/cat-can-pop-4k.webp";
import { caseRoot } from "./landing-cases";
import s from "./creator-story.module.css";

const examples = [
  {
    key: "pet", name: "宠物科普", opening: "用反差提问",
    before: "今天聊聊猫为什么不理人。",
    after: "喊它十遍不理，罐头一响就到？",
    reason: "先拍它眯着眼偷看。拉环“咔哒”一响，切到两只小爪子扒上桌沿。",
    left: { image: sleepy.src, sources: [sleepySmall, sleepy, sleepyLarge], position: "35% 12%", alt: "主人在厨房喊它，橘白猫趴在沙发靠背上，偷偷睁开一只眼" },
    right: { image: curious.src, sources: [curiousSmall, curious, curiousLarge], position: "54% 50%", alt: "罐头拉环刚拉开，橘白猫已经扒着桌沿，瞪圆了眼睛" },
    action: "登录开始创作",
  },
  {
    key: "product", name: "商品带货", opening: "从使用场景切入",
    before: "今天介绍一款支架可调的显示器。",
    after: "键盘快掉了，屏幕还能往后挪吗？",
    reason: "先拍悬在桌边的键盘，再把屏幕往后推，拍出桌面多了多少空间。",
    left: { image: "desk-s3", position: "center 29%", alt: "讲解人坐在显示器旁展示桌面" },
    right: { image: "desk-s1", position: "center 47%", alt: "从屏幕后面拍摄支架的调节动作" },
    action: "去做带货视频",
  },
  {
    key: "talk", name: "知识口播", opening: "说出共同经历",
    before: "今天分享几个短视频剪辑技巧。",
    after: "剪了一整晚，还没随手拍的那条火？",
    reason: "并排放出两条视频的前三秒，暂停在第一帧，讲清哪一处更吸引人。",
    left: { image: presenter.src, position: "center 32%", alt: "创作者坐在相机前讲解" },
    right: { image: afterPosting.src, position: "center 51%", alt: "电脑上开着剪辑软件，创作者低头看着手机" },
    action: "登录开始创作",
  },
] as const;

function Opening({ shot, label, copy }: {
  shot: { image: string; position: string; alt: string; sources?: readonly (typeof sleepy)[] }; label: string; copy: string;
}) {
  const url = shot.image.startsWith("/") ? shot.image : caseRoot + "/" + shot.image + ".webp";
  return (
    <figure>
      <div className={s.frame}>
        <img src={url} alt={shot.alt} loading="lazy" decoding="async"
          srcSet={shot.sources?.map(item => item.src + " " + item.width + "w").join(", ")}
          sizes={shot.sources ? "(max-width: 760px) 92vw, (min-width: 1800px) 770px, 43vw" : undefined}
          style={{ objectPosition: shot.position }} />
      </div>
      <figcaption><span>{label}</span>{copy}</figcaption>
    </figure>
  );
}

type ActionProps = {
  onLogin: () => void; onStartCommerce: () => void;
};

export function OpeningComparison({ onLogin, onStartCommerce }: ActionProps) {
  const [index, select] = useState(0);
  const item = examples[index];
  const action = item.key === "product" ? onStartCommerce : onLogin;
  return (
    <section id="swh-business" data-swh-panel className={"lf-panel " + s.compare} aria-labelledby="opening-title">
      <div className="lf-wrap">
        <div className={s.heading}>
          <h2 id="opening-title"><span className="lf-clause">同一个选题，</span><span className="lf-clause lf-color">两种开场。</span></h2>
          <div className={s.options} data-rise="copy" role="group" aria-label="选择改写示例">
            {examples.map((entry, i) =>
              <button type="button" aria-pressed={i === index} key={entry.key} onClick={() => select(i)}>{entry.name}</button>)}
          </div>
        </div>
        <div aria-live="polite">
          <div className={s.frames} key={item.key} data-example={item.key}>
            <Opening shot={item.left} label="常见开场" copy={item.before} />
            <Opening shot={item.right} label={item.opening} copy={item.after} />
          </div>
          <div className={s.tip} data-rise="last">
            <p><strong>镜头怎么接</strong>{item.reason}</p>
            <button type="button" onClick={action}>{item.action} <ArrowRight size={17} /></button>
          </div>
        </div>
      </div>
    </section>
  );
}
