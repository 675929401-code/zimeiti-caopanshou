// Advisory only. We can inspect the actual submitted text, not infer wardrobe
// from an uploaded photo. Never rewrite dialogue, actions or an existing job.
const dependsOnClothing = /(?:抽绳|帽绳|衣兜|帽檐|发夹|发圈|马尾|辫子|兜帽|拉链|裙摆|卫衣|连帽衫|牛仔裤|牛仔(?:夹克|外套)|棒球(?:衫|服)|针织(?:衫|开衫)|(?:黄|蓝|粉|白|红|黑|橙|卡其|绿色|紫)(?:色)?(?:[\u4e00-\u9fff]{0,5})(?:外套|夹克|开衫|衬衫|裙|鞋|裤)|\b(?:hoodie|drawstrings?|ponytail|hair clips?|jeans|cardigan|denim jacket|skirt|sneakers?)\b)/giu;
const pauseInstruction = /(?:画面定格|全场静止|静帧保持|保持静帧|画面完全静止|全画面静止|定格画面|静止[一二三四五\d.]+秒|\bfreeze[- ]frame\b|\bhold (?:the |a )?still (?:image|frame)\b)/iu;
const explicitPause = /(?:定格|别动|静止|暂停|停在这一帧|一动不动|静帧|freeze[- ]frame)/iu;

// Explicit numbered highlights are stable across drafts. Duration, free-form
// prose and the number of English captions alone cannot determine panel count.
export function numberedStoryboardHighlights(text: string) {
  return [...text.matchAll(/第\s*([1-9]\d*)\s*格\s*高光\s*[：:]/gu)].map(m=>m[1]);
}

export function highEnergyShotReview(card: { narration?: string; imagePrompt: string; videoPrompt: string }, boundPerson: boolean) {
  const hints: string[] = [];
  // Only inspect explicit director board layouts. Leave plain prompts,
  // standalone photos and hand-authored video scripts alone.
  if (/英文栏实印文字|底栏|白带/u.test(card.imagePrompt)) {
    const shots = numberedStoryboardHighlights(card.imagePrompt);
    if (["1,2,3,4","1,2,3,4,5"].includes(shots.join(","))) {
      const labels = [...card.imagePrompt.matchAll(/\bFrame\s*([1-5])\s*[：:]\s*[A-Za-z]/giu)].map(m=>m[1]);
      const missing = shots.filter(n=>!labels.includes(n));
      if (missing.length) hints.push("分镜图缺少第 " + missing.join("、") + " 格的英文注释。可补上对应动作，视频词仍按镜头顺序描述。");
      else if (labels.length !== shots.length) hints.push("分镜图有重复的英文编号，请核对每格对应的动作。");
    }
  }
  if (boundPerson) {
    const details = [card.imagePrompt, card.videoPrompt].map((text, i) => {
      const hits = [...new Set(text.match(dependsOnClothing))].slice(0, 3);
      return hits.length ? (i ? "视频" : "图词及格注") + "含“" + hits.join("、") + "”" : "";
    }).filter(Boolean);
    if (details.length) hints.push(details.join("，") + "。请对照本段已采用的人物图，核对穿搭及依赖这些物件的动作。");
  }
  if (!explicitPause.test(card.narration || "") && card.videoPrompt.split(/[，,。；;！!\n]/u).some(
    clause => pauseInstruction.test(clause) && !/(?:禁止|不做|不要|不能|避免|不得|不许|无定格|\bno\b|\bavoid\b|do not)/iu.test(clause)
  )) hints.push("视频词含定格安排。口播未要求静止时，让主体从准备动作经过分镜瞬间，演到反应和余势。");
  return hints.join(" ");
}
