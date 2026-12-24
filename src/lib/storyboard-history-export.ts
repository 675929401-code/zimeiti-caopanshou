export type ShotMedia = "image" | "video";
export type HistoryShot = {
  id: string;
  order: number;
  imageRetryBlocked?: boolean;
  imageWaitStopped?: boolean;
  videoMonitoringPaused?: boolean;
  imageBillingState?: string;
  imagePriceCharged?: number;
  narration?: string;
  label?: string;
  imagePrompt?: string;
  videoPrompt?: string;
  hasImagePrompt?: boolean;
  hasVideoPrompt?: boolean;
  videoRetryable?: boolean;
  imageRecoveryReady?: boolean;
  hasContent?: boolean;
  imageStatus: string;
  imageUrl?: string;
  imageRecordId?: string;
  imageAssetId?: string;
  imageMediaState?: string;
  videoStatus: string;
  videoTaskId?: string;
  videoThumbnailUrl?: string;
  videoExpiresAt?: string;
  videoError?: string;
};

// Empty editor slots are not shots. Never renumber around a gap or failure.
export function hasHistoryContent(card: {
  hasContent?: boolean; imageStatus: string; videoStatus: string;
  imagePrompt?: unknown; videoPrompt?: unknown; narration?: unknown; imageExactText?: unknown;
  referenceImageUrls?: unknown; visualAssetRefs?: unknown; videoInputs?: unknown; visualAssetSelectionMode?: string;
  imageUrl?: unknown; videoTaskId?: unknown; imageRecordId?: unknown;
}) {
  return card.hasContent === true || [card.imageStatus, card.videoStatus].some(s => s && s !== "idle")
    || [card.imagePrompt, card.videoPrompt, card.narration, card.imageExactText, card.imageUrl,
      card.videoTaskId, card.imageRecordId].some(v => typeof v === "string" && v.trim().length > 0)
    || (card.visualAssetSelectionMode !== "project" && Array.isArray(card.visualAssetRefs) && card.visualAssetRefs.length > 0)
    || (Array.isArray(card.referenceImageUrls) && card.referenceImageUrls.some(url =>
      !Array.isArray(card.visualAssetRefs) || !card.visualAssetRefs.some(ref => ref?.ownedReferenceUrl === url)))
    || Boolean(card.videoInputs);
}

export function historyTitle(title: string, date: string) {
  const text = title.trim()
    .replace(/^(提示词草稿（待核对）|Agent 分镜)\s*·\s*\d+\s*(?:个生产段|段)$/u, "$1");
  return !text || text === "未命名分镜项目" ? `分镜草稿 · ${date}` : text;
}

export function historyCover(cards: HistoryShot[], now: number) {
  const video = cards.find(c => shotState(c, "video", now) === "可用");
  if (video) return video;
  return cards.find(c => shotState(c, "image", now) === "可用");
}

export const shotNumber = (n: number) => String(n).padStart(3, "0");
export const mediaName = (kind: ShotMedia) => kind === "video" ? "视频" : "分镜图";

export function orderedShots(cards: readonly HistoryShot[]) {
  return [...cards].sort((a, b) => a.order - b.order);
}

// Only inherit a deadline or cover for the exact same video attempt.
export function currentShots(cards: HistoryShot[], saved?: HistoryShot[]) {
  const byId = new Map(saved?.map(card => [card.id, card]));
  return orderedShots(cards.map(card => {
    const match = byId.get(card.id);
    if (!match || !card.videoTaskId || card.videoTaskId !== match.videoTaskId) return card;
    return { ...card, videoThumbnailUrl: match.videoThumbnailUrl, videoExpiresAt: match.videoExpiresAt };
  }));
}

export function shotState(card: HistoryShot, kind: ShotMedia, now = Date.now()) {
  const status = kind === "video" ? card.videoStatus : card.imageStatus;
  if (kind === "image" && status === "failed" && card.imageRetryBlocked) return "核对中";
  if (status === "failed") return "失败";
  if (status === "cancelled") return "已取消";
  if (status === "queued") return "排队中";
  if (status === "running") return "生成中";
  if (kind === "image" && card.imageMediaState === "expired") return "已过期";
  if (kind === "image" && card.imageMediaState === "unavailable") return "暂不可用";
  if (status !== "done") return "未生成";
  if (kind === "video") {
    if (Date.parse(card.videoExpiresAt || "") <= now) return "已过期";
    if (!card.videoTaskId || card.videoError) return "暂不可用";
  } else if (!card.imageUrl) return "暂不可用";
  return "可用";
}

// Filter the drawer only. Archives still retain original segment numbers
// and the missing-file report, even when previews have expired.
export function historyRowVisible(card: HistoryShot, now: number) {
  const states = [shotState(card, "image", now), shotState(card, "video", now)];
  return states.every(s => s === "未生成")
    || states.some(s => ["可用", "失败", "排队中", "生成中", "核对中", "已取消"].includes(s));
}

export function needsAttention(card: HistoryShot, now: number) {
  return (["image", "video"] as const).some(kind =>
    shotState(card, kind, now) === "失败");
}

function cleanTitle(title: string) {
  return Array.from(title.replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").trim()).slice(0, 48).join("") || "分镜项目";
}

export function shotFile(order: number, title: string, kind: ShotMedia, ext = "") {
  return `${shotNumber(order)}_${cleanTitle(title)}_${mediaName(kind)}${ext ? "." + ext : ""}`;
}

type HistoryItem = { categoryKey: string; segment: string; project: string };
export function legacyOrder(item: HistoryItem) {
  return item.categoryKey === "storyboard-workbench" ? Number(/^(?:分镜|分段|任务)\s*(\d+)$/u.exec(item.segment)?.[1]) || 0 : 0;
}

// Keep unrelated workspaces and unnumbered legacy records in their original slots.
export function orderedHistorySelection<T extends HistoryItem>(items: T[]) {
  const numbered = items.filter(legacyOrder).sort((a,b) =>
    a.project.localeCompare(b.project, "zh-CN") || legacyOrder(a) - legacyOrder(b));
  let i = 0;
  return items.map(item => legacyOrder(item) ? numbered[i++] : item);
}

type ArchiveOptions = {
  title: string;
  cards: HistoryShot[];
  kind: ShotMedia;
  signal: AbortSignal;
  read: (shot: HistoryShot) => Promise<{ blob: Blob; extension: string }>;
  progress: (index: number, total: number) => void;
};

// Resolve files sequentially so ticket expiry, completion time and click order
// cannot shuffle the timeline. A failed read never creates an empty clip.
export async function buildShotArchive({ title, cards, kind, read, signal, progress }: ArchiveOptions) {
  const { Zip, ZipPassThrough, strToU8 } = await import("fflate");
  const chunks: Blob[] = [];
  const archive = new Zip((error, data) => {
    if (error) throw error;
    chunks.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  const sorted = orderedShots(cards);
  if (sorted.some((card, i) => !Number.isSafeInteger(card.order) || card.order < 1 || card.order === sorted[i - 1]?.order)) {
    throw new Error("分段编号有冲突，请刷新项目后重新导出");
  }
  let count = 0;
  const missing: string[] = [];
  const lines = [cleanTitle(title) + " · " + mediaName(kind), "分段\t文件或状态"];
  for (const [i, card] of sorted.entries()) {
    signal.throwIfAborted();
    progress(i + 1, sorted.length);
    const num = shotNumber(card.order);
    let state: string = shotState(card, kind);
    let result: Awaited<ReturnType<typeof read>> | undefined;
    if (state === "可用") {
      try {
        result = await read(card);
        if (!result.blob.size) throw new Error();
      } catch {
        signal.throwIfAborted();
        result = undefined;
        state = "读取失败，请重试";
      }
    }
    if (!result) {
      lines.push(num + "\t" + state);
      missing.push(num);
      continue;
    }
    const name = shotFile(card.order, title, kind, result.extension);
    const entry = new ZipPassThrough(name);
    archive.add(entry);
    for (let start = 0; start < result.blob.size; start += 1024 * 1024) {
      signal.throwIfAborted();
      const end = start + 1024 * 1024;
      entry.push(new Uint8Array(await result.blob.slice(start, end).arrayBuffer()), end >= result.blob.size);
    }
    count++;
    lines.push(num + "\t" + name);
  }
  signal.throwIfAborted();
  if (!count) throw new Error("没有可下载的" + mediaName(kind) + "，请刷新或检查作品有效期");
  const manifest = new ZipPassThrough("分段清单.txt");
  archive.add(manifest);
  manifest.push(strToU8("\ufeff" + lines.join("\r\n")), true);
  archive.end();
  return { blob: new Blob(chunks, { type: "application/zip" }), filename: cleanTitle(title) + "_" + mediaName(kind) + ".zip", count, missing };
}
