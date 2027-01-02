import Image from "next/image";
import { ArrowDown } from "lucide-react";
import profile from "@/assets/landing/agents/profile.webp";
import benchmark from "@/assets/landing/agents/benchmark.webp";
import petStore from "@/assets/landing/agents/pet-store.webp";
import construction from "@/assets/landing/agents/construction.webp";
import restaurant from "@/assets/landing/agents/restaurant.webp";
import fashion from "@/assets/landing/agents/fashion.webp";
import retail from "@/assets/landing/agents/retail.webp";
import beauty from "@/assets/landing/agents/beauty.webp";
import auto from "@/assets/landing/agents/auto.webp";
import repair from "@/assets/landing/agents/repair.webp";
import education from "@/assets/landing/agents/education.webp";
import s from "./creator-agents.module.css";

// Public examples only. No private catalog, agent identifiers or launch actions.
const examples = [
  ["商业IP定位", "从经历里找到账号方向", "/avatars/optimized/ip-positioning-v1-256.jpg"],
  ["账号主页包装", "用一句简介讲清你的特长", profile],
  ["对标账号拆解", "拆解同行留住观众的开场", benchmark],
  ["内容选题策划", "用手头素材排出两周选题", "/avatars/roles-v1/topic-planner.webp"],
  ["爆款裂变选题", "把一个热题拆成多个选题", "/avatars/cute-semantic/agent-cute-02.webp"],
  ["泛流量选题师", "从热门话题切入你的行业", "/avatars/roles-v1/audience-radar.webp"],
  ["宠物赛道口播策划助手", "把养宠难题写成科普口播", "/avatars/cute-semantic/agent-cute-01.webp"],
  ["人群画像洞察", "找出观众最想问的问题", "/avatars/roles-v1/personas.webp"],
  ["门店账号起步", "为新店规划第一批短视频", "/avatars/roles-v1/store-launch.webp"],
  ["门店获客引擎", "把到店前的顾虑写成脚本", "/avatars/roles-v1/store-map.webp"],
  ["宠物门店获客编导", "讲清洗护和寄养的细节", petStore],
  ["建材装修获客编导", "用工地实拍讲透选材门道", construction],
  ["盖瓦小玲子智能体", "用屋顶案例讲选瓦与施工", "/avatars/cute-semantic/agent-cute-20.webp"],
  ["餐饮门店爆款编导", "讲出招牌菜背后的故事", restaurant],
  ["服装门店种草编导", "把试穿体验写成种草口播", fashion],
  ["小店零售引流编导", "用街坊故事介绍店里好物", retail],
  ["美业门店获客编导", "把到店咨询写成护理问答", beauty],
  ["汽车门店获客编导", "把检测结果讲成保养建议", auto],
  ["家政维修接单编导", "用上门实录讲清服务流程", repair],
  ["教培亲子招生编导", "用课堂片段回答家长疑问", education],
] as const;

export function CreatorAgents({ onCompare }: { onCompare: () => void }) {
  return (
    <section id="swh-production" data-swh-panel className={"lf-panel " + s.showcase} aria-labelledby="creator-question">
      <div className="lf-wrap">
        <div className={s.intro}>
          <div>
            <div className={s.kicker} data-rise="label">创作智能体 · 能力展示</div>
            <h2 id="creator-question"><span className="lf-clause">你很上镜，</span><span className="lf-clause lf-color">下一条讲什么？</span></h2>
          </div>
          <p data-rise="copy">从一条粉丝留言里挖出一组选题，从你的经历里提炼观点。智能体帮你写好开场，再按你的语气，写成拿起手机就能拍的口播稿。</p>
        </div>
        <ul className={s.gallery} aria-label="创作智能体示例，仅供展示">
          {examples.map(([name, task, portrait]) => (
            <li key={name}>
              <Image src={portrait} width={64} height={64} loading="lazy" unoptimized alt="" draggable={false} />
              <div><h3>{name}</h3><p>{task}</p></div>
            </li>
          ))}
        </ul>
        <div className={s.note} data-rise="last">
          <p>智能体按行业和创作任务专门调校，支持 <strong>GPT</strong>、<strong>Claude</strong> 等大模型。</p>
          <button type="button" onClick={onCompare}>看看开场怎么改 <ArrowDown size={17} aria-hidden="true" /></button>
        </div>
      </div>
    </section>
  );
}
