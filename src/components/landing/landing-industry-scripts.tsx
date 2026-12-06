import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { BIP_STEPS } from "@/lib/business-ip/catalog";

const writingSteps = BIP_STEPS.slice(3, 5);

const examples = [
  {
    id: "restaurant",
    industry: "餐饮门店",
    title: "两个人第一次来，怎么点",
    hook: "两个人下馆子，最怕还没开吃，桌子先摆满了。",
    body: "先问一句，哪道菜是今天现做的，再问一份够几个人吃。想吃特色的，先点一份，再配一份清爽的菜。主食别急着点，头两道上齐了，看分量再加。你看，这就是两个人桌上两道菜的分量。下次到店之前，还可以翻翻菜单，先选一道你们都想吃的。",
    close: "下次刷到探店视频，除了看招牌菜，也看看两个人实际点了多少。",
    shot: "拍刚出锅的主菜，再拉远拍双人桌的实际分量。",
  },
  {
    id: "garage",
    industry: "汽修门店",
    title: "小保养报价，先比这三项",
    hook: "同样叫小保养，两张报价单差不少，差在哪儿？",
    body: "先看机油的规格和用量，再看机滤是哪款，最后看工时有没有单独算。三项列在一起，对照自己车的保养手册，就知道这两张单子有没有报同一套项目。看到「建议更换」，让师傅说清检查时看到了什么，再问现在换和下次保养再换，各有什么影响。",
    close: "先把项目和规格对齐，最后再比总价。",
    shot: "拍两张去掉车牌、电话的报价单，用手逐项指给镜头看。",
  },
  {
    id: "pets",
    industry: "宠物科普",
    title: "小狗躲开你的手，下一步怎么做",
    hook: "你一伸手，小狗就把头扭开了。这时候，先停一下。",
    body: "把手收回来，退开一点，让它自己决定要不要靠近。再看看它刚才在做什么，身边有没有陌生人或声音，退开以后它的身体有没有放松。同一个转头，放在不同场景里，意思可能不一样。光拍一个表情，很难看出它为什么躲。",
    close: "下次遇到它犹豫，先给一点空间，再看它愿不愿意回来。",
    shot: "先拍狗狗和人的完整位置，再拍人退开后狗狗自己的动作。",
  },
] as const;

export function LandingIndustryScripts() {
  const [selected, setSelected] = useState(0);
  const [copyResult, setCopyResult] = useState<{ id: string; success: boolean }>();
  const example = examples[selected];

  async function copyScript() {
    try {
      await navigator.clipboard.writeText([example.hook, example.body, example.close].join("\n\n"));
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
      <div className="swh-section-heading">
        <h2 id="swh-industry-title">行业<span className="swh-section-emphasis">口播样稿</span></h2>
      </div>
      <div className="swh-industry-card">
        <div className="swh-industry-switcher" role="group" aria-label="选择口播行业">
          {examples.map(({ id, industry }, index) => (
            <button type="button" key={id} aria-pressed={selected === index}
              onClick={() => { setSelected(index); setCopyResult(undefined); }}>
              {industry}
            </button>
          ))}
        </div>
        <article className="swh-industry-draft" aria-labelledby="swh-industry-draft-title">
          <div className="swh-industry-draft-heading">
            <div>
              <p className="swh-industry-agents">{writingSteps.map(step => step.name).join(" · ")}</p>
              <h3 id="swh-industry-draft-title">{example.title}</h3>
            </div>
            <button type="button" className="swh-industry-copy" onClick={copyScript}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? "已复制" : copyFailed ? "重试复制" : "复制口播"}
            </button>
          </div>
          <div className="swh-industry-body">
            <p>{example.hook}</p>
            <p>{example.body}</p>
            <p>{example.close}</p>
          </div>
          <p className="swh-industry-shot"><strong>怎么拍</strong>{example.shot}</p>
          <span className="swh-industry-copy-status" role="status">
            {copyResult?.id === example.id && (copyResult.success ? "口播正文已复制。" : "复制未成功，请选中正文复制。")}
          </span>
        </article>
      </div>
    </section>
  );
}
