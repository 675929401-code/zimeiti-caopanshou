"use client";

import { useId, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Clapperboard, Clock3, Eraser, Film, ImagePlay, NotebookPen, Search, WandSparkles, X, BookOpen } from "lucide-react";
import type { Square } from "./square-navigation";
import { flowActions, type TrackStep } from "@/lib/square-track-flow";
import styles from "./square-track-flow.module.css";

const icons = { extract: Search, rewrite: NotebookPen, format: Eraser, segment: Clock3, direct: WandSparkles,
  send: Clapperboard, create: ImagePlay, note: BookOpen };

function Cat() {
  return <svg viewBox="0 0 94 80" fill="none" aria-hidden="true" strokeWidth="1.75" stroke="#805033">
<ellipse cx="47" cy="71" rx="39" ry="4" stroke="none" fill="#e9f0fa"/>
<path d="m16 40 24-10 39 8-32 13z" fill="#c99a60"/>
<path d="M27 33Q23 23 26 8q1-3 4-2l12 8q6-1 12 1L67 7q3-1 3 3l-1 17q9 19-20 21-24 2-22-15Z" fill="#ffc47c"/>
<path d="m30 12 6 5-6 4zm35 1-6 6 6 3z" fill="#f78676" stroke="none"/>
<path d="M44 14v5m6-5v5m6-4-1 4"/><path d="M33 38q-1-6 6-8 5 0 9-6 4 7 10 7 6 1 5 8l-7 6H40Z" fill="#fff9e8" stroke="none"/>
<path d="M41 29q-2-4-5 0m19 0q3-4 5 0m-15 4h5l-2 2zM48 35q-3 4-5 1m5-1q3 4 5 1"/><path d="m25 31 7 2m-9 4 9-1m33-3 10-2m-10 5 9 1"/>
<path d="m16 39 31 8 32-8-3 26-28 9-29-9Z" fill="#f8cd8e"/><path d="m47 47 1 27m-32-35-8 8 30 9 9-9 9 9 31-10-8-7" fill="#ffdfab"/>
<path d="M28 45q-2-7 5-7 8 0 7 9 0 4-5 4-6 0-7-6Zm29 2q-2-8 6-9 7 0 6 6-2 7-7 7-5 0-5-4Z" fill="#fff7e5"/><path d="m32 46 1 4m3-4 1 4m24-4 1 4m3-5 1 4"/>
<path d="M14 13v10m-5-5h10m62-6v8m-4-4h8" stroke="#669cff" strokeWidth="2.5"/>
</svg>;
}

type Props = {
  steps: TrackStep[];
  active?: TrackStep;
  pick: (step?: TrackStep) => void;
  square: Square;
  pet: boolean;
  related: number;
  showCards: () => void;
};

export function SquareTrackFlow({ steps, active, pick, square, pet, related, showCards }: Props) {
  const [example, setExample] = useState(false);
  const rail = useRef<HTMLOListElement>(null);
  const id = useId();
  const index = active ? steps.indexOf(active) : -1;
  const action = active && flowActions[active.kind];
  const canOpen = action && square.directory.some(item => !item.external && item.route === action.route);
  const hasExample = !!active?.example;
  function choose(i: number, focus = false) {
    const next = steps[i];
    if (focus) rail.current?.querySelectorAll("button")[next ? i : index]?.focus({preventScroll:true});
    if (!next) setExample(false);
    pick(next);
  }
  return <div className={styles.panel} role="region" aria-label="视频制作流程" onKeyDown={e=>{
    if(e.key === "Escape" && active) { e.preventDefault(); choose(-1,true); }
  }}>
    <ol className={styles.rail} data-long={steps.length>7 || steps.some(s=>s.title.length>10) || undefined} ref={rail}>
      {steps.map((s,i)=>{
        const Icon = icons[s.kind];
        return <li key={s.key}>
          <button type="button" aria-expanded={s===active} aria-controls={id} aria-label={"第"+(i+1)+"步，"+s.title}
            onClick={()=>choose(s===active?-1:i)} onKeyDown={e=>{
              const pos={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:steps.length-1}[e.key];
              if(pos!==undefined){e.preventDefault();choose(Math.min(Math.max(pos,0),steps.length-1),true)}
            }}>
            <Icon aria-hidden="true" className={styles.icon} strokeWidth={1.85}/>
            <span>{s.title}</span>
          </button>
          {i<steps.length-1&&<ArrowRight aria-hidden="true" className={styles.arrow}/>}
        </li>;
      })}
    </ol>
    <div id={id} className={styles.body} hidden={!active}>
      {active&&<>
        <div className={styles.row}>
          <div className={styles.help} aria-live="polite">
            <strong>第 {index+1} 步</strong><p>{active.detail}</p>
          </div>
          <div className={styles.tools}>
            {related>0&&<button type="button" onClick={showCards}>查看相关智能体（{related}）</button>}
            {action&&canOpen&&<a href={action.route} target="_blank" rel="noopener noreferrer" title="在新标签页打开">{action.label}<ArrowUpRight size={15}/></a>}
            {hasExample&&<button type="button" aria-expanded={example} aria-controls={id+"-example"} onClick={()=>setExample(!example)}>{example?"收起例子":"看例子"}</button>}
            {index<steps.length-1&&<button type="button" className={styles.next} onClick={()=>choose(index+1)}>下一步<ArrowRight size={15}/></button>}
            <button type="button" className={styles.close} aria-label="收起步骤说明" onClick={()=>choose(-1,true)}><X size={17}/></button>
          </div>
        </div>
        {hasExample&&<div className={styles.example} id={id+"-example"} hidden={!example}>
          {pet?<Cat/>:<Film size={30} aria-hidden="true"/>}
          <div>{active.exampleTitle&&<strong>{active.exampleTitle}</strong>}<p>{active.example}</p></div>
        </div>}
      </>}
    </div>
  </div>;
}
