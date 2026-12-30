import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import kite from "@/assets/landing/editorial/route-animation-kite.webp";
import fox from "@/assets/landing/editorial/route-animation.webp";
import rain from "@/assets/landing/rainy-day-story.webp";
import tea from "@/assets/landing/editorial/case-sparkling-tea.webp";
import glass from "@/assets/landing/pear-product-shot.webp";
import desk from "@/assets/landing/creator-desk.webp";
import walk from "@/assets/landing/editorial/case-city-walk.webp";
import cosmos from "@/assets/landing/editorial/orbit-dark.webp";
import flower from "@/assets/landing/florist-merchant.webp";
import { coverOutputSizes, type CoverOutputRatio, type CoverCreationScenario } from "./cover-workbench-client";
import styles from "./cover-workbench.module.css";

const plates = {
  kite: [kite.src, "追风的夏天", "SUMMER DAYS", "30%"],
  fox: [fox.src, "夜航", "NIGHTFALL", "30%"],
  rain: [rain.src, "下雨的街角", "SUNDAY WALK", "49%"],
  tea: [tea.src, "一口入夏", "CITRUS TEA", "50%"],
  glass: [glass.src, "青梨气泡", "PEAR & SODA", "50%"],
  desk: [desk.src, "给生活留白", "SLOW LIVING", "48%"],
  walk: [walk.src, "沿江漫步", "CITY WALK", "49%"],
  cosmos: [cosmos.src, "星环之旅", "INTO ORBIT", "48%"],
  flower: [flower.src, "花与日常", "IN BLOOM", "44%"],
};
const editions: Record<CoverCreationScenario, (keyof typeof plates)[]> = {
  script: ["kite","rain","fox"], product: ["tea","glass","desk"],
  reference: ["walk","cosmos","flower"], background: ["flower","desk","walk"],
};

export function StyleSample({ styleKey }: { styleKey: string }) {
  const art = styleKey === "funny-cartoon" ? fox : kite;
  return <span aria-hidden="true" className={styles.styleSample} style={{backgroundImage: `url("${art.src}")`}} />;
}

export function CoverEdition({ mode, ratio, contrast }: {
  mode: CoverCreationScenario; ratio: CoverOutputRatio; contrast: boolean;
}) {
  const [index, setIndex] = useState(0);
  const collection = contrast ? (["fox","kite","rain"] as const) : editions[mode];
  const turn = (by: number) => setIndex((index + by + collection.length) % collection.length);
  const size = coverOutputSizes[ratio];
  const aspect = size.width / size.height;
  const landscape = aspect > 1;
  return <div className={styles.edition} data-landscape={landscape || undefined}>
    <div className={styles.prints} style={{aspectRatio: aspect,
      width: `min(${landscape ? 77 : 58}cqw, ${aspect * 69}cqh, ${landscape ? 630 : 420}px)`}}>
      {[-1, 0, 1].map(offset => {
        const id = collection[(index + offset + collection.length) % collection.length];
        const [src, title, label, focus] = plates[id];
        return <div className={styles.print} key={id} data-side={offset} data-print={id} aria-hidden={offset !== 0}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" style={{ objectPosition: focus + " center" }}/>
          <div><small>{label}</small><strong>{title}</strong></div>
        </div>;
      })}
    </div>
    <div className={styles.pageTurn}>
      <button type="button" aria-label="上张示例" onClick={() => turn(-1)}><ChevronLeft size={17}/></button>
      <span aria-live="polite">{plates[collection[index]][1]}</span>
      <button type="button" aria-label="下张示例" onClick={() => turn(1)}><ChevronRight size={17}/></button>
    </div>
  </div>;
}
