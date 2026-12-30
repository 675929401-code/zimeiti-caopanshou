export type ShotMedia = "image" | "video";
export type HistoryShot = {
  id: string;
  order: number;
  imageRetryBlocked?: boolean;
  imageWaitStopped?: boolean;
  imageSubmittedAt?: number;
  videoStartedAt?: number;
  imageError?: string;
  videoStatusDetail?: string;
  videoMonitoringPaused?: boolean;
  videoBillingState?: string;
  videoPriceCharged?: number;
  videoSameRequestKeyRequired?: boolean;
  imageBillingState?: string;
  imagePriceCharged?: number;
  narration?: string;
  label?: string;
  imagePrompt?: string;
  videoPrompt?: string;
  samePromptCardId?: string;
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

// Link exact pairs inside one project for display only. No prompt text or
// fingerprint is added to summaries. Multiple matches cannot identify a peer.
export function pairedPromptIds(cards: readonly {id: string; imagePrompt?: string; videoPrompt?: string}[]) {
  const groups = new Map<string, string[]>();
  for (const card of cards) {
    if (!card.imagePrompt?.trim() || !card.videoPrompt?.trim()) continue;
    const key = JSON.stringify([card.imagePrompt, card.videoPrompt]);
    const ids = groups.get(key);
    if (ids) ids.push(card.id);
    else groups.set(key, [card.id]);
  }
  const pairs = new Map<string, string>();
  for (const ids of groups.values()) {
    if (ids.length !== 2 || ids[0] === ids[1]) continue;
    pairs.set(ids[0], ids[1]);
    pairs.set(ids[1], ids[0]);
  }
  return pairs;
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

export function storyboardBillingReview(state: unknown) {
  if (state === "quote_exceeded") return "视频已生成，费用超过本次授权上限，未自动扣款。请保留原单并联系管理员核对。";
  if (state === "billing_review") return "视频已生成，账单需要核对，未追加扣款。请保留原单并联系管理员。";
  return "";
}

export function shotState(card: HistoryShot, kind: ShotMedia, now = Date.now()) {
  const status = kind === "video" ? card.videoStatus : card.imageStatus;
  if (kind === "image" && status === "failed" && card.imageRetryBlocked) return card.imageWaitStopped ? "已停止等待" : "核对中";
  if (status === "failed") return "失败";
  if (status === "cancelled") return "已取消";
  if (kind === "video" && ["running", "queued"].includes(status) && storyboardBillingReview(card.videoBillingState)) return "账单待确认";
  if (["running", "queued"].includes(status) && (kind === "video" ? card.videoMonitoringPaused : card.imageWaitStopped)) return "已停止等待";
  if (status === "running" || status === "queued") {
    const start = kind === "image" ? card.imageSubmittedAt : card.videoStartedAt;
    if (start && now - start >= (kind === "image" ? 15 : 30) * 60_000) return "等待超时";
  }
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

export function earliestVideoExpiry(cards: readonly HistoryShot[], now: number) {
  let first = Infinity;
  for (const card of cards) {
    const expiry = Date.parse(card.videoExpiresAt || "");
    if (expiry > now && expiry < first && shotState(card, "video", now) === "可用") first = expiry;
  }
  return first;
}

// Filter the drawer only. Archives still retain original segment numbers
// and the missing-file report, even when previews have expired.
export function historyRowVisible(card: HistoryShot, now: number) {
  const states = [shotState(card, "image", now), shotState(card, "video", now)];
  return states.every(s => s === "未生成")
    || states.some(s => ["可用", "失败", "排队中", "生成中", "已停止等待", "等待超时", "核对中", "账单待确认", "已取消"].includes(s));
}

export function needsAttention(card: HistoryShot, now: number) {
  return (["image", "video"] as const).some(kind =>
    ["失败", "核对中", "暂不可用", "账单待确认", "已停止等待", "等待超时"].includes(shotState(card, kind, now)));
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

type ArchiveProject = { id: string; updatedAt: string | number; cards: HistoryShot[] };

// A short, non-secret display label for distinguishing similarly named exports.
// It never authorizes a read and never contains a task ID or a signed URL.
function revisionLabel(project: ArchiveProject, kind: ShotMedia) {
  const saved = new Date(project.updatedAt);
  const stamp = Number.isFinite(saved.getTime())
    ? [saved.getFullYear(), saved.getMonth()+1, saved.getDate()].map(n => String(n).padStart(2,"0")).join("")
    : "未标日期";
  const ids = [...project.cards].sort((a,b)=>a.order-b.order).map(card => [
    card.order, card.id, kind === "video" ? card.videoTaskId : card.imageRecordId || card.imageAssetId,
  ]);
  const serial = JSON.stringify([project.id, saved.getTime(), ids]);
  let tag = 2166136261;
  for (let i=0; i<serial.length; i++) tag = Math.imul(tag ^ serial.charCodeAt(i), 16777619);
  return stamp + "_" + (tag >>> 0).toString(16).padStart(8, "0").toUpperCase();
}

type ArchiveOptions = {
  project?: ArchiveProject;
  title: string;
  cards: HistoryShot[];
  kind: ShotMedia;
  signal: AbortSignal;
  read: (shot: HistoryShot) => Promise<{ blob: Blob; extension: string }>;
  progress: (index: number, total: number) => void;
  volumeBytes?: number;
  onReadFailure?: (failed: HistoryShot[]) => void;
};

// Resolve files sequentially so ticket expiry, completion time and click order
// cannot shuffle the timeline. A failed read never creates an empty clip.
export function shotArchiveName(title: string, kind: ShotMedia, project?: ArchiveProject) {
  return cleanTitle(title) + "_" + mediaName(kind) + (project ? "_" + revisionLabel(project, kind) : "") + ".zip";
}

type ArchiveWriter = Pick<FileSystemWritableFileStream, "write" | "close" | "abort">;

// A second download must refer to the same files, even if the project was
// edited while the first ZIP was being saved. No signed URLs are persisted.
export function retryArchiveCards(current: HistoryShot[], failed: HistoryShot[], kind: ShotMedia, now = Date.now()) {
  const identify = (shot: HistoryShot) => kind === "video" ? shot.videoTaskId : shot.imageRecordId || shot.imageAssetId || shot.imageUrl;
  const retry: HistoryShot[] = [];
  for (const original of failed) {
    const shot = current.find(item => item.id === original.id && item.order === original.order);
    if (!shot || !identify(original) || identify(shot) !== identify(original) || shotState(shot, kind, now) !== "可用") return [];
    retry.push(shot);
  }
  return retry;
}

export async function buildShotArchive(options: ArchiveOptions) {
  const { chunks, ...meta } = await assembleShots(options);
  return { ...meta, blob: new Blob(chunks, { type: "application/zip" }) };
}

export async function saveShotArchive(options: ArchiveOptions, handle: { createWritable(): Promise<ArchiveWriter> }) {
  options.signal.throwIfAborted();
  const writer = await handle.createWritable();
  try {
    const { filename, count, missing, failedReads, remaining } = await assembleShots(options, writer);
    options.signal.throwIfAborted();
    await writer.close();
    return { filename, count, missing, failedReads, remaining, blob: null };
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

async function assembleShots({ title, cards, kind, read, signal, progress, project, volumeBytes, onReadFailure }: ArchiveOptions, writer?: ArchiveWriter) {
  const filename = shotArchiveName(title, kind, project);
  const { Zip, ZipPassThrough, strToU8 } = await import("fflate");
  const chunks: Blob[] = [];
  // Feed the file system one block at a time. The fallback keeps the ordinary
  // browser download path when no native picker is available.
  const flush = async () => {
    if (!writer) return;
    for (const chunk of chunks) {
      signal.throwIfAborted();
      await writer.write(chunk);
    }
    chunks.length = 0;
  };
  let bytes = 0;
  const archive = new Zip((error, data) => {
    if (error) throw error;
    bytes += data.byteLength;
    if (bytes >= 0xffffffff) throw new Error("压缩包超过 4 GB，请分批选择下载");
    chunks.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  const sorted = orderedShots(cards);
  if (sorted.some((card, i) => !Number.isSafeInteger(card.order) || card.order < 1 || card.order === sorted[i - 1]?.order)) {
    throw new Error("分段编号有冲突，请刷新项目后重新导出");
  }
  let count = 0;
  const missing: string[] = [];
  const failedReads: HistoryShot[] = [];
  const remaining: HistoryShot[] = [];
  // Leave room for ZIP32 metadata. On a browser without a writer, bound the
  // amount retained for the fallback Blob. Do not split a single video.
  const volume = Math.min(volumeBytes ?? Infinity, (writer ? 3584 : 512) * 1024 * 1024);
  let payload = 0;
  const lines = [cleanTitle(title) + " · " + mediaName(kind), ...(project ? ["导出版本 " + filename] : []), "分段\t文件或状态"];
  for (const [i, card] of sorted.entries()) {
    signal.throwIfAborted();
    progress(i + 1, sorted.length);
    const num = shotNumber(card.order);
    let state: string = shotState(card, kind);
    if (state === "可用" && (remaining.length || payload >= volume)) {
      remaining.push(card);
      lines.push(num + "\t后续分包");
      continue;
    }
    let result: Awaited<ReturnType<typeof read>> | undefined;
    if (state === "可用") {
      try {
        result = await read(card);
        if (!result.blob.size) throw new Error();
      } catch {
        signal.throwIfAborted();
        result = undefined;
        state = "读取失败，请重试";
        failedReads.push(card);
      }
    }
    if (!result) {
      if (kind === "video" && state === "未生成" && shotState(card, "image") === "核对中") state = "未生成 · 分镜图原单核对中";
      lines.push(num + "\t" + state);
      missing.push(num);
      continue;
    }
    if (count && payload + result.blob.size > volume) {
      remaining.push(card);
      lines.push(num + "\t后续分包");
      continue;
    }
    payload += result.blob.size;
    const name = shotFile(card.order, title, kind, result.extension);
    const entry = new ZipPassThrough(name);
    archive.add(entry);
    for (let start = 0; start < result.blob.size; start += 1024 * 1024) {
      signal.throwIfAborted();
      const end = start + 1024 * 1024;
      entry.push(new Uint8Array(await result.blob.slice(start, end).arrayBuffer()), end >= result.blob.size);
      if (writer) await flush();
    }
    count++;
    lines.push(num + "\t" + name);
  }
  signal.throwIfAborted();
  if (!count) {
    if (failedReads.length) onReadFailure?.(failedReads);
    throw new Error("没有可下载的" + mediaName(kind) + (failedReads.length ? "，文件读取失败，请重试" : "，请刷新或检查作品有效期"));
  }
  const manifest = new ZipPassThrough("分段清单.txt");
  archive.add(manifest);
  manifest.push(strToU8("\ufeff" + lines.join("\r\n")), true);
  archive.end();
  await flush();
  return { chunks, filename, count, missing, failedReads, remaining };
}
