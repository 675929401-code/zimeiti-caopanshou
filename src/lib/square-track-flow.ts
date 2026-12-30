// Only built-in actions can navigate. Guide text and example copy are always rendered as plain text.
export const flowKinds = ["extract", "rewrite", "format", "segment", "direct", "send", "create", "note"] as const;
export type FlowKind = typeof flowKinds[number];
export type TrackStep = {
  key: string;
  kind: FlowKind;
  title: string;
  detail: string;
  exampleTitle: string;
  example: string;
  agentIds: string[];
};
export type TrackFlow = { enabled: boolean; steps: TrackStep[] };
export const flowLimit = 12;
export const flowActions: Partial<Record<FlowKind, { route: string; label: string }>> = {
  extract: { route: "/tools?tab=text", label: "去提取文案" },
  format: { route: "/tools?tab=format", label: "去文字排版" },
  segment: { route: "/tools?tab=segment", label: "去智能分段" },
  create: { route: "/storyboard-workbench", label: "打开分镜编排" },
};

const first = "我花了两百块给橘子买了个新猫窝。拆完快递，我刚把猫窝摆好，回头一看，这家伙已经钻进纸箱里，抱着尾巴打起呼噜了。";
const second = "趁它醒了，我把纸箱挪到了窗边。它绕过新猫窝，一头扎回箱子里。合着我花了两百块买了个纸箱，还送了个猫窝。";

export function petFlowTemplate(rewriters: string[], directors: string[]): TrackFlow {
  const step = (kind: FlowKind, title: string, detail: string, exampleTitle: string, example: string, agentIds: string[] = []): TrackStep =>
    ({ key: kind, kind, title, detail, exampleTitle, example, agentIds });
  return { enabled: true, steps: [
    step("extract", "找爆款文案",
      "看到想参考的热门宠物视频，复制分享链接，粘到「文案提取」里，拿到口播稿。",
      "找一个让养猫人有共鸣的问题", "比如你刷到一条热门视频，开头问“为什么猫不睡新买的猫窝，偏爱装猫窝的纸箱？”先记下这个问题。"),
    step("rewrite", "改成自己的话",
      "把参考稿发给文案智能体，换成你和宠物的真实经历。写带货稿时，再说清产品的用法。",
      "把问题换成你家的故事", first + second, rewriters),
    step("format", "去空行和空格",
      "把改好的稿子粘到「文字排版」，点「开始排版」，再复制整理好的文案。",
      "清掉多余的空格和空行", "排版前　我花了两百块　 给橘子　 买了个新猫窝。\n排版后　我花了两百块给橘子买了个新猫窝。"),
    step("segment", "按秒数分段",
      "如果常用的视频模型一次生成 10 秒，就在「智能分段」里选 10 秒。分好后点「复制结果」。",
      "按每段 10 秒来分", "第 1 段　" + first + "\n第 2 段　" + second),
    step("direct", "AI 写提示词",
      "把分好的文案发给分镜导演，让它逐段写出画面和动作提示词。",
      "这段话可以直接发给智能体", "请按下面的文案逐段写分镜，每段 10 秒。每段都写一份生图提示词和一份视频提示词。主角始终是同一只白爪橘猫，场景都在我家客厅。", directors),
    step("send", "推送到分镜",
      "在智能体回复下方点「创作工具」，再选「推送到分镜编排」。核对每段文案和画面有没有对上。",
      "推送后看一眼镜头顺序", "第 1 镜要看到新猫窝和纸箱里的橘子，第 2 镜才是橘子在窗边。顺序不对，先调整再生成。"),
    step("create", "生成图片或视频",
      "在「分镜编排」里先生成图片。只要图片就直接下载，想做视频就选满意的图，再点「生成视频」。",
      "先看画面，再看动作", "图片里，白爪橘猫蜷在纸箱中，旁边是空猫窝。做视频时，让镜头从空猫窝移向纸箱，最后停在橘子轻轻抖动的耳朵上。"),
  ] };
}

// A step can point only to cards already present in this particular track.
export function restrictFlow(flow: TrackFlow, members: Set<string>): TrackFlow {
  return { ...flow, steps: flow.steps.map(s => ({ ...s, agentIds: s.agentIds.filter(id => members.has(id)) })) };
}
