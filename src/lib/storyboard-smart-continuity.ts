/** Optional image-to-image continuity. Existing projects keep their recorded execution mode. */
export type ShotContinuity = "auto" | "previous" | "cut";
export type ShotSource = { continuityCardId?: string; continuityRecordId?: string };
type Shot = {
  id: string; order?: number; sceneId?: string; sceneZone?: string; imagePrompt: string;
  continuityChoice?: ShotContinuity; referenceImageUrls: string[];
  visualAssetRefs?: Array<{ assetId: string; role: string }>;
  imageStatus: string; imageReferenceState?: string; imageRecordId?: string;
  imageRequestSnapshot?: ShotSource & { prompt: string };
};
type Project = { smartContinuity?: boolean; executionMode?: string; cards: Shot[] };
export type ShotPlan = { previousId?: string; label: string; reason: string; blocked?: boolean };

/** A scene, prop or preceding board uses a picture slot, not a second character slot. */
export function storyboardCastIssue(roles: readonly { role: string }[] | undefined, limit: number) {
  const count = roles?.filter(item => item.role === "character" || item.role === "pet").length || 0;
  if (count <= limit) return "";
  return limit ? `已选 ${count} 个角色，模型最多支持 ${limit} 个，请减少角色或切换模型` : "模型不支持角色参考，请切换生图模型";
}

function scene(card: Shot) {
  const explicit = card.sceneId?.trim();
  if (explicit) return explicit;
  const label = card.imagePrompt.match(/(?:^|[\n，,。；;])\s*(?:场景|地点|位置|scene|location)\s*[:：]\s*([^，,。；;\n|]{1,40})/iu)?.[1].trim();
  if (label) return label;
  // Only infer a location when the opening description is unambiguous.
  const places = new Set(card.imagePrompt.slice(0, 100).match(/厨房|客厅|卧室|餐厅|办公室|会议室|门厅|玄关|阳台|咖啡店|商场|超市|教室|走廊|服装店|直播间|车内|地铁站|公园|街头|浴室|书房/gu));
  return places.size === 1 ? [...places][0] : undefined;
}
function actors(card: Shot) {
  return card.visualAssetRefs?.filter(ref => ref.role === "character" || ref.role === "pet").map(ref => ref.assetId) || [];
}
function follows(previous: Shot, card: Shot) {
  const a = scene(previous), b = scene(card);
  if (a && b && a !== b) return false;
  if (/(?:切换场景|场景切换|转场至|换场|场景切至|镜头切到另|与此同时|另一边|次日|多年后|次日清晨|闪回|另一个场景|新场景|cut to:)/iu.test(card.imagePrompt)) return false;
  const oldCast = actors(previous), cast = actors(card);
  if (oldCast.length && cast.length && !cast.some(id => oldCast.includes(id))) return false;
  if (a && b && a === b) return true;
  if (previous.sceneZone && card.sceneZone && previous.sceneZone === card.sceneZone) return true;
  return /(?:承接|接续|沿用|续接|紧接|延续|接上|接着)(?:前一|上一个|上一|前|上)?(?:分镜|镜头|画面|镜|段|动作)|(?:同一|同个)(?:场景|机位|空间|地点)|保持(?:上一|前一|上)(?:段|镜)|(?:^|[，。；\n])\s*(?:接着|紧接着|随后|继续)|same scene|continue from/iu.test(card.imagePrompt);
}
export function planShot(run: Project, cardId: string, limit: number, bound?: number, previewAuto = false): ShotPlan {
  const index = run.cards.findIndex(c => c.id === cardId), card = run.cards[index];
  if (!run.smartContinuity || run.executionMode === "chained" || index <= 0 || !card || (!previewAuto && card.continuityChoice === "cut"))
    return { label: "独立构图", reason: "只使用本段提示词和已选素材" };
  const previous = run.cards[index - 1], manual = !previewAuto && card.continuityChoice === "previous";
  if (!manual && !follows(previous, card)) return { label: "独立构图", reason: "未识别到连续动作，保留本段自己的参考" };
  const slots = bound ?? card.referenceImageUrls.length;
  if (slots >= limit) return {
    label: manual ? "缺参考位" : limit ? "保留本段参考" : "独立构图", blocked: manual,
    reason: limit ? "本段参考已占满模型上限，需切换多图模型才能承接上段" : "当前模型不支持参考图，无法承接上段",
  };
  return { previousId: previous.id, label: "接第" + (previous.order ?? index) + "段",
    reason: "保留本段已选素材，再用上一张分镜图衔接动作与位置" };
}

/** Follow only previously recorded links. An unrelated scene must not invalidate later shots. */
export function sourceStillCurrent(run: Project, cardId: string, source?: ShotSource): boolean {
  let index = run.cards.findIndex(card => card.id === cardId);
  while (source?.continuityCardId || source?.continuityRecordId) {
    const previous = run.cards[--index];
    if (!previous || previous.id !== source.continuityCardId || !source.continuityRecordId ||
        previous.imageRecordId !== source.continuityRecordId || previous.imageStatus !== "done" ||
        previous.imageReferenceState === "stale" ||
        (previous.imageRequestSnapshot && previous.imageRequestSnapshot.prompt !== previous.imagePrompt)) return false;
    source = previous.imageRequestSnapshot;
  }
  return true;
}

export function continuityPrompt(snapshot: ShotSource & { prompt: string; referenceImageUrls: string[]; visualAssetRefs?: Array<{role: string;boundReferenceUrl?: string;ownedReferenceUrl?: string}> }) {
  if (!snapshot.continuityCardId) return snapshot.prompt;
  const n = snapshot.referenceImageUrls.length + 1;
  const cast = snapshot.visualAssetRefs?.flatMap(ref => {
    const i = snapshot.referenceImageUrls.indexOf(ref.boundReferenceUrl || ref.ownedReferenceUrl || "");
    return i >= 0 && (ref.role === "character" || ref.role === "pet") ? ["第" + (i + 1) + "张"] : [];
  }) ?? [];
  return [snapshot.prompt, cast.length ? cast.join("、") + "用于保持角色身份与造型，以角色图为准。" : "",
    "第" + n + "张是上一段分镜图。承接其结束时的动作、朝向和空间关系，按本段剧情重新构图，不照搬上一段的文字、分格和画面。"].filter(Boolean).join("\n");
}

// Hold a slot until the card has a confirmed result. Pacing alone cannot
// bound long generations and can fill the member queue before autosave.
const MAX_ACTIVE_BOARD_IMAGES = 2;

/** Roots can overlap. Failed dependencies only skip their own descendants. */
export async function runShotBatch(ids: string[], dependencies: Map<string, string>, current: () => boolean,
  generate: (id: string) => Promise<boolean>, pace: () => Promise<unknown>) {
  const pending = new Set(ids), active = new Map<string, Promise<void>>(), failed = new Set<string>(), skipped: string[] = [];
  let dispatched = false;
  while (pending.size && current()) {
    if (active.size >= MAX_ACTIVE_BOARD_IMAGES) {
      await Promise.race(active.values());
      continue; // Recheck project, cancellation and dependencies after waiting.
    }
    let next: string | undefined;
    for (const id of pending) {
      const parent = dependencies.get(id);
      if (parent && failed.has(parent)) { pending.delete(id); failed.add(id); skipped.push(id); continue; }
      if (parent && (active.has(parent) || pending.has(parent))) continue;
      next = id; break;
    }
    if (!next) {
      if (!active.size) break;
      await Promise.race(active.values()); continue;
    }
    const id = next;
    if (dispatched) await pace();
    if (!current()) break;
    pending.delete(id); dispatched = true;
    const task = generate(id).then(ok => { if (!ok) failed.add(id); }, () => { failed.add(id); })
      .finally(() => { active.delete(id); });
    active.set(id, task);
  }
  await Promise.all(active.values());
  return skipped;
}
