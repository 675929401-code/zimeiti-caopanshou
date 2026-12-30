"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { chooseStoryboardFile, manualStoryboardSave, saveFailure, saveStoryboardVideoAs } from "@/lib/storyboard-video-save";
import { chooseCoverFile } from "@/lib/cover-file-export";
import { AlertCircle, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Film, ImageIcon, Images, LoaderCircle, LocateFixed, Play, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StoryboardProjectSummary } from "@/lib/storyboard-project-contract";
import { videoPaymentLabel } from "@/lib/storyboard-video-batch";
import {
  buildShotArchive, saveShotArchive, earliestVideoExpiry, storyboardBillingReview, shotArchiveName, currentShots, hasHistoryContent, historyCover, mediaName, needsAttention, orderedShots, pairedPromptIds, shotFile, shotNumber, shotState,
  retryArchiveCards, type HistoryShot, type ShotMedia,
} from "@/lib/storyboard-history-export";
import { checkFailedArchive, historyImage, readShotFile, videoTicket, type HistoryAccess } from "@/lib/storyboard-history-media";
import { STORAGE_PAUSED, STORAGE_PAUSED_ADMIN } from "@/lib/media-storage-read-status";
import { canRequestMissing, historySelection, historyTargets, shotNarration, type HistoryIntent, type HistoryQuote } from "@/lib/storyboard-history-actions";
import styles from "./storyboard-history-drawer.module.css";

type Project = {
  incomplete?: boolean;
  videoModelId?: string;
  id: string; title: string; cards: HistoryShot[]; cardCount: number; updatedAt: string | number; submittedAt?: string | null; current?: boolean;
};
type Props = {
  open: boolean;
  onClose: () => void;
  current: { id: string; title: string; cards: HistoryShot[]; updatedAt: number };
  includeCurrent: boolean;
  projects: StoryboardProjectSummary[];
  access: HistoryAccess;
  loading: boolean;
  nextOffset: number | null;
  refresh: (offset?: number) => Promise<void>;
  refreshShotStatus: (id: string) => Promise<void>;
  error: string;
  blocked: boolean;
  saved: boolean;
  videoRequirements: (projectId: string, modelId?: string) => { image: boolean; prompt: boolean } | undefined;
  initialIntent?: HistoryIntent;
  onConsumeIntent: () => void;
  feedback: string;
  quote: (intent: HistoryIntent) => HistoryQuote;
  onGenerate: (intent: HistoryIntent, quote: HistoryQuote) => Promise<void>;
  onLocate: (projectId: string, cardId?: string, intent?: HistoryIntent) => void;
  onArchive: () => void;
};

function dateLabel(value: string | number) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

function useMediaUrl(shot: HistoryShot, kind: ShotMedia, access: HistoryAccess, enabled: boolean) {
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const { id, order, imageStatus, videoStatus, imageUrl, imageAssetId, videoTaskId, imageRecordId } = shot;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const item = { id, order, imageStatus, videoStatus, imageUrl, imageAssetId, videoTaskId, imageRecordId };
    let objectUrl = "";
    setSource("");
    setError("");
    void (async () => {
      if (kind === "video") {
        const url = await videoTicket(item, access, signal);
        if (!signal.aborted) setSource(url);
      } else if (imageUrl?.startsWith("blob:")) {
        setSource(imageUrl);
      } else {
        const blob = await historyImage(item, access, AbortSignal.any([signal, AbortSignal.timeout(60_000)]));
        if (!signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setSource(objectUrl);
        }
      }
    })().catch(error => {
      if (!signal.aborted) setError(error instanceof Error && [STORAGE_PAUSED, STORAGE_PAUSED_ADMIN].includes(error.message)
        ? error.message : "文件暂时无法读取");
    });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [enabled, id, kind, imageStatus, videoStatus, order, imageUrl, imageAssetId, videoTaskId, imageRecordId, access, retry]);
  useEffect(() => {
    if (!enabled || error !== "播放失败" || kind !== "video" || !videoTaskId) return;
    const controller = new AbortController();
    void checkFailedArchive(videoTaskId, access, controller.signal).then(detail => {
      if (detail && !controller.signal.aborted) setError(detail);
    }).catch(() => {});
    return () => controller.abort();
  }, [access, enabled, error, kind, videoTaskId]);
  return { source, error, fail: () => setError(kind === "video" ? "播放失败" : "文件暂时无法读取"),
    retry: () => { setSource(""); setError(""); setRetry(v => v + 1); } };
}

function imageKey(projectId: string, shot: HistoryShot) {
  return JSON.stringify([projectId, shot.id, shot.imageRecordId || shot.imageAssetId || shot.imageUrl]);
}

function videoKey(projectId: string, shot: HistoryShot) {
  return JSON.stringify([projectId, shot.id, "video", shot.videoTaskId]);
}

function Cover({ shot, access, video, image, onUnavailable }: {
  shot: HistoryShot; access: HistoryAccess; video: boolean; image: boolean; onUnavailable: (kind: ShotMedia, detail: string) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [broken, setBroken] = useState("");
  const poster = video && shot.videoThumbnailUrl !== broken ? shot.videoThumbnailUrl : "";
  const fallback = useMediaUrl(shot, "image", access, visible && image && !video);
  const frame = useMediaUrl(shot, "video", access, visible && video && !poster);
  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "120px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  // A database entry alone does not prove that its bytes are still readable.
  // Keep transient failures in this drawer session only. Never rewrite generation status.
  useEffect(() => {
    if (video && !poster && frame.error) onUnavailable("video", frame.error);
    else if (!video && image && fallback.error) onUnavailable("image", fallback.error);
  }, [frame.error, fallback.error, video, image, poster, onUnavailable]);
  const src = video ? poster : image && !fallback.error ? fallback.source : "";
  return <span ref={ref} className={styles.cover} aria-hidden="true">
    {src && visible ? <img src={src} alt="" onError={() => poster ? setBroken(poster) : fallback.fail()} />
      : video && visible && frame.source && !frame.error
        ? <video src={frame.source + "#t=0.05"} muted playsInline preload="metadata" onError={frame.fail} />
        : <LoaderCircle className={styles.spin} size={15} />}
    {video && <i><Play size={10} fill="currentColor" /></i>}
  </span>;
}

function Preview({ shot, kind, access, onRead }: { shot: HistoryShot; kind: ShotMedia; access: HistoryAccess; onRead: (error: string) => void }) {
  const media = useMediaUrl(shot, kind, access, true);
  useEffect(() => { if (media.error) onRead(media.error); }, [media.error, onRead]);
  if (media.error) return <div className={styles.readError}>
    <p role="status">{media.error === "播放失败" ? "视频已生成，暂时无法播放。可重读原文件，无需重新生成。" : media.error}</p>
    <button className={styles.retry} onClick={media.retry}><RefreshCw size={16} />重读原文件</button>
  </div>;
  if (!media.source) return <LoaderCircle className={styles.spin} aria-label="正在加载预览" />;
  return kind === "video"
    ? <video src={media.source} controls autoPlay playsInline controlsList="nodownload" onLoadedData={() => onRead("")} onError={media.fail} />
    : <img src={media.source} alt={`分段 ${shotNumber(shot.order)} 分镜图`} onLoad={() => onRead("")} onError={media.fail} />;
}

// Keep receipts and time limits available without repeating the script in the shot list.
function shotDetails(card: HistoryShot, now: number) {
  const video = shotState(card, "video", now);
  const image = shotState(card, "image", now);
  return [
    "分镜图 · " + image + (card.imageBillingState === "not_charged" ? " · 未扣费"
      : card.imageBillingState === "settled" && typeof card.imagePriceCharged === "number" ? " · 已结算 ¥" + card.imagePriceCharged.toFixed(2) : ""),
    image !== "可用" && card.imageError,
    "视频 · " + video,
    video === "失败" ? card.videoError : (video === "已停止等待" && card.videoStatusDetail),
    video === "可用" && card.videoExpiresAt && dateLabel(card.videoExpiresAt) && dateLabel(card.videoExpiresAt) + " 到期",
    video === "账单待确认" && storyboardBillingReview(card.videoBillingState),
    card.videoMonitoringPaused && ["queued", "running"].includes(card.videoStatus) && "已停止等待，原单未撤销",
    ["done", "failed", "cancelled"].includes(card.videoStatus) && (card.videoTaskId || card.videoBillingState) && videoPaymentLabel(card.videoBillingState, card.videoPriceCharged),
    card.videoSameRequestKeyRequired && "请打开本段，沿用原请求号单独重试",
  ].filter(Boolean).join(" · ");
}

function toggleSet(before: Set<string>, id: string) {
  const next = new Set(before);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

function HistoryPanel(props: Props) {
  const { current, projects, includeCurrent, loading, error, nextOffset, access, blocked, refresh, onLocate, onArchive } = props;
  const [now, setNow] = useState(Date.now);
  const [query, setQuery] = useState("");
  const [issues, setIssues] = useState(false);
  const [expiryFirst, setExpiryFirst] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set<string>(props.initialIntent ? [current.id] : []));
  const [selection, setSelection] = useState<{ id: string; ids: Set<string> } | null>(null);
  const [localIntent, setLocalIntent] = useState<HistoryIntent>();
  useEffect(() => {
    if (props.initialIntent) setExpanded(before => before.has(current.id) ? before : new Set([...before, current.id]));
  }, [current.id, props.initialIntent]);
  const intent = localIntent || props.initialIntent;
  const quote = intent ? props.quote(intent) : null;
  const currentPairs = useMemo(() => pairedPromptIds(current.cards), [current.cards]);
  const completedPeers = quote && !quote.reason
    ? current.cards.filter(card => quote.ids.includes(currentPairs.get(card.id) || "") && shotState(card, "video", now) === "可用")
    : [];
  const dismissIntent = () => { setLocalIntent(undefined); props.onConsumeIntent(); };
  const request = (project: Project, action: HistoryIntent) => {
    if (project.current) setLocalIntent(action);
    else onLocate(project.id, undefined, action);
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<{ project: Project; card: HistoryShot; kind: ShotMedia } | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [retryFiles, setRetryFiles] = useState<{ owner: string; projectId: string; kind: ShotMedia; failed: HistoryShot[]; more: boolean }>();
  const [unreadable, setUnreadable] = useState(() => new Map<string, string>());
  const storageWarning = [...unreadable.values()].find(value => value === STORAGE_PAUSED || value === STORAGE_PAUSED_ADMIN);
  const toggleUnreadable = (key: string, detail: string) => setUnreadable(previous => {
    if ((previous.get(key) || "") === detail) return previous;
    const next = new Map(previous);
    if (detail) next.set(key, detail);
    else next.delete(key);
    return next;
  });
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    setRetryFiles(undefined);
    setNotice("");
    return () => active.current?.abort();
  }, [access.userId, access.token]);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => { clearInterval(interval); active.current?.abort(); };
  }, []);

  const groups = useMemo(() => {
    const saved = projects.find(p => p.id === current.id);
    const list: Project[] = projects.filter(p => p.id !== current.id).map(p => ({ ...p, cards: orderedShots(p.cards || []) }));
    if (includeCurrent || saved) list.unshift({
      ...current, current: true, submittedAt: saved?.submittedAt, title: current.title.trim() || "未命名分镜项目",
      updatedAt: props.saved && saved?.updatedAt ? saved.updatedAt : current.updatedAt,
      cards: currentShots(current.cards, saved?.cards), cardCount: current.cards.length,
    });
    return list.map(project => {
      const incomplete = project.cards.length !== project.cardCount;
      const cards = project.cards.filter(hasHistoryContent).map(card => {
        const missingImage = unreadable.has(imageKey(project.id, card));
        const missingVideo = unreadable.has(videoKey(project.id, card));
        return !missingImage && !missingVideo ? card : {
          ...card, ...(missingImage ? { imageMediaState: "unavailable" } : {}),
          ...(missingVideo ? { videoError: "无法读取" } : {}),
        };
      });
      return { ...project, title: project.title.trim() || "未命名分镜项目", cards,
        incomplete, cardCount: cards.length };
    });
  }, [projects, current, includeCurrent, props.saved, unreadable]);
  const activeProjects = JSON.stringify(groups.filter(group => !group.current && group.cards.some(card =>
    (["running", "queued"].includes(card.imageStatus) && !card.imageWaitStopped)
    || (card.imageRetryBlocked && !card.imageWaitStopped && !card.imageRecordId)
    || (["running", "queued"].includes(card.videoStatus) && !card.videoMonitoringPaused)
  )).map(group => group.id));
  const { refreshShotStatus } = props;
  useEffect(() => {
    const ids: string[] = JSON.parse(activeProjects);
    if (!ids.length) return;
    let cursor = 0, fetching = false;
    const tick = async () => {
      if (fetching || document.visibilityState !== "visible") return;
      fetching = true;
      const results = await Promise.allSettled(Array.from({ length: Math.min(3, ids.length) },
        () => refreshShotStatus(ids[cursor++ % ids.length])));
      fetching = false;
      if (results.some(result => result.status === "rejected")) setNotice("部分原单状态未能刷新，已保留上次结果。");
    };
    const timer = window.setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [activeProjects, refreshShotStatus]);
  const term = query.trim().toLowerCase();
  const matches = groups.filter(group => (group.title.toLowerCase().includes(term)
    || group.cards.some(card => shotNarration(card).toLowerCase().includes(term)))
    && (!issues || group.cards.some(card => needsAttention(card, now))));
  const deadlines = new Map(matches.map(group => [group.id, earliestVideoExpiry(group.cards, now)]));
  if (expiryFirst) matches.sort((a, b) => deadlines.get(a.id)! - deadlines.get(b.id)!);
  const viewerProject = viewer && groups.find(p => p.id === viewer.project.id);
  const previewCards = viewer && viewerProject ? viewerProject.cards.filter(c => shotState(c, viewer.kind, now) === "可用") : [];
  const previewIndex = previewCards.findIndex(c => c.id === viewer?.card.id &&
    (viewer.kind === "image" ? imageKey : videoKey)(viewer.project.id, c) === (viewer.kind === "image" ? imageKey : videoKey)(viewer.project.id, viewer.card));
  const move = (offset: number) => {
    const next = previewCards[previewIndex + offset];
    if (viewer && next) setViewer({ ...viewer, card: next });
  };

  function retryFailedFiles() {
    if (!retryFiles || retryFiles.owner !== access.userId || active.current) return;
    const project = groups.find(group => group.id === retryFiles.projectId);
    const cards = project && retryArchiveCards(project.cards, retryFiles.failed, retryFiles.kind);
    if (!project || !cards?.length) {
      setRetryFiles(undefined);
      setNotice("原文件已变化、过期或暂时无法读取，请刷新后重新选择。");
      return;
    }
    void download({ ...project, cards }, retryFiles.kind, undefined, true);
  }

  async function download(project: Project, kind: ShotMedia, single?: HistoryShot, retry = false) {
    if (active.current) return;
    const remember = (failed: HistoryShot[], remaining: HistoryShot[] = []) => {
      if (controller.signal.aborted) return;
      setRetryFiles(failed.length || remaining.length
        ? { owner: access.userId, projectId: project.id, kind, failed: [...remaining, ...failed], more: remaining.length > 0 } : undefined);
    };
    if (!retry) setRetryFiles(undefined);
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setNotice("");
    try {
      // The picker needs the original click, before tickets or ZIP assembly.
      if (!single || kind === "video") setBusy("选择保存位置…");
      const video = kind === "video" && (single || (project.cards.length === 1 ? project.cards[0] : undefined));
      if (video) {
        const message = await saveStoryboardVideoAs(shotFile(video.order, project.title, "video", "mp4"), signal,
          async () => (await readShotFile(video, project.title, "video", access, signal)).blob,
          () => setBusy("正在保存分段 " + video.order));
        signal.throwIfAborted();
        setNotice(message);
        return;
      }
      const archiveName = shotArchiveName(project.title, kind, project);
      const destination = single ? null : kind === "video" ? await chooseStoryboardFile(archiveName, true)
        : (await chooseCoverFile("", undefined, archiveName, true, mediaName(kind) + "压缩包"))?.handle;
      signal.throwIfAborted();
      if (single) setBusy("正在读取分段 " + shotNumber(single.order));
      const options: Parameters<typeof buildShotArchive>[0] = {
        project, title: project.title, cards: project.cards, kind, signal,
        progress: (i, total) => setBusy(`正在打包${mediaName(kind)}  ${i} / ${total}`),
        read: card => readShotFile(card, project.title, kind, access, signal),
        onReadFailure: remember,
      };
      if (destination) {
        const archive = await saveShotArchive(options, destination);
        signal.throwIfAborted();
        remember(archive.failedReads, archive.remaining);
        setNotice(`已保存 ${archive.count} 个文件 · ${destination.name}${archive.remaining.length ? "，其余文件已分包，请继续保存" : ""}${archive.missing.length ? "，未包含 " + archive.missing.join("、") + "，详见分段清单" : ""}`);
        return;
      }
      const archive = single ? await options.read(single).then(file => ({
        blob: file.blob, filename: shotFile(single.order, project.title, kind, file.extension), count: 1, missing: [] as string[], failedReads: [] as HistoryShot[], remaining: [] as HistoryShot[],
      })) : await buildShotArchive(options);
      signal.throwIfAborted();
      if (kind === "video") {
        setBusy("请选择链接另存为");
        await manualStoryboardSave(archive.blob, archive.filename, signal);
        remember(archive.failedReads, archive.remaining);
        setNotice("另存为窗口已关闭");
        return;
      }
      const link = document.createElement("a");
      const url = URL.createObjectURL(archive.blob);
      link.href = url;
      link.download = archive.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      remember(archive.failedReads, archive.remaining);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const missing = archive.missing;
      const message = missing.length ? `，未包含 ${missing.slice(0, 4).join("、")}${missing.length > 4 ? " 等" : ""}，详见分段清单` : "";
      setNotice(single ? `已发起下载 · ${archive.filename}` : `已发起下载 · ${archive.count} ${kind === "image" ? "张分镜图" : "段视频"}${message}`);
    } catch (err) {
      setNotice(signal.aborted || (err instanceof Error && err.name === "AbortError") ? "已取消下载"
        : kind === "video" ? saveFailure(err) : err instanceof Error && ["NotAllowedError", "NoModificationAllowedError", "QuotaExceededError"].includes(err.name)
          ? "无法写入，请检查保存位置的权限和可用空间" : single ? "文件读取失败，请刷新后再试" : err instanceof Error && /分段编号有冲突|没有可下载|压缩包超过/.test(err.message) ? err.message : "打包失败，请重试");
    } finally {
      active.current = null;
      setBusy("");
    }
  }

  return <>
    <header className={styles.header}>
      <div className={styles.titleBar}>
        <Dialog.Title>创作历史</Dialog.Title>
        <button aria-label="刷新历史" disabled={loading} onClick={() => { setUnreadable(new Map()); void refresh(); }}><RefreshCw size={16} className={loading ? styles.spin : ""} /></button>
        <Dialog.Close aria-label="关闭历史"><X size={20} /></Dialog.Close>
      </div>
      <div className={styles.tools}>
        <label><Search size={16} /><input type="search" placeholder="搜索项目或口播原文" aria-label="搜索项目" value={query} onChange={e => { setQuery(e.target.value); setSelection(null); if (scrollRef.current) scrollRef.current.scrollTop = 0; }} /></label>
        <button aria-pressed={expiryFirst} title="按已加载项目中最早到期的可用视频排序" onClick={() => {
          setExpiryFirst(value => !value);
          if (scrollRef.current) scrollRef.current.scrollTop = 0;
        }}>{expiryFirst && <Check size={15} />}到期优先</button>
        <button aria-pressed={issues} onClick={() => { setIssues(!issues); setSelection(null); if (scrollRef.current) scrollRef.current.scrollTop = 0; }}>
          {issues ? <Check size={15} /> : <AlertCircle size={15} />}只看待处理
        </button>
      </div>
      <Dialog.Description className={styles.description}>视频保留 72 小时，请及时下载。</Dialog.Description>
      {storageWarning && <p className={styles.storageWarning} role="status">{storageWarning}</p>}
    </header>
    <div className={styles.scroll} ref={scrollRef}>
      {error && <p className={styles.message} role="alert">{error}</p>}
      {!matches.length && <div className={styles.empty} role="status">
        {loading ? <LoaderCircle className={styles.spin} /> : <Images size={28} />}
        <strong>{loading ? "正在读取项目" : issues ? "没有匹配的异常分段" : query ? "未找到匹配的项目" : "暂无分镜项目"}</strong>
        {!loading && (issues || query) && <button onClick={() => { setIssues(false); setQuery(""); setSelection(null); if (scrollRef.current) scrollRef.current.scrollTop = 0; }}>查看所有项目</button>}
      </div>}
      {matches.map(project => {
        const open = expanded.has(project.id);
        const regionId = "history-" + project.id;
        const cards = project.cards;
        const byId = new Map(cards.map(c => [c.id, c]));
        const expires = deadlines.get(project.id) ?? Infinity;
        const images = historySelection(cards, null, "image", now).length;
        const videos = historySelection(cards, null, "video", now).length;
        const problems = cards.filter(card => needsAttention(card, now));
        const rows = issues ? problems : cards;
        const ready = rows.filter(c => shotState(c, "video", now) === "可用" || shotState(c, "image", now) === "可用");
        const selecting = selection?.id === project.id;
        const checked = selecting ? selection.ids : null;
        const incomplete = project.incomplete;
        const cover = historyCover(cards, now);
        const markMissing = (card: HistoryShot, type: ShotMedia, detail: string) =>
          toggleUnreadable((type === "video" ? videoKey : imageKey)(project.id, card), detail);
        const activeCount = cards.filter(c => (["image", "video"] as const).some(kind =>
          ["排队中", "生成中"].includes(shotState(c, kind, now)))).length;
        const targetBlocked = Boolean(busy || (!project.current && blocked));
        const requires = open ? props.videoRequirements(project.id, project.videoModelId) : undefined;
        const prerequisite = (card: HistoryShot, kind: ShotMedia) => {
          if (kind === "image") return (card.hasImagePrompt ?? Boolean(card.imagePrompt?.trim())) ? "" : "待填提示词";
          if (requires?.image && shotState(card, "image", now) !== "可用") {
            if (card.imageRetryBlocked) return "原图待确认";
            return card.imageStatus === "failed" ? "请先重试生图" : "待分镜图";
          }
          if (requires?.prompt && !(card.hasVideoPrompt ?? card.videoPrompt?.trim())) return "待填提示词";
          return "";
        };
        const pending = { image: 0, video: 0 };
        if (open && !incomplete && !issues && !selecting) {
          for (const kind of ["image", "video"] as const) {
            const targets = historyTargets(cards, { kind });
            pending[kind] = project.current ? props.quote({ kind }).ids.length
              : targets.filter(c => !prerequisite(c, kind)).length;
          }
        }
        return <section className={styles.group} key={project.id} data-open={open}>
          <div className={styles.summary}>
            <button type="button" className={styles.projectJump} disabled={targetBlocked}
              aria-label={"定位项目 " + project.title} title="在工作台中打开整个项目，查看填写和生成状态"
              onClick={() => onLocate(project.id)}>
              {cover ? <Cover key={imageKey(project.id, cover) + videoKey(project.id, cover)} shot={cover} access={access}
                video={shotState(cover, "video", now) === "可用"} image={shotState(cover, "image", now) === "可用"}
                onUnavailable={(kind, detail) => markMissing(cover, kind, detail)} /> : <span className={styles.cover}><Images size={19} /></span>}
              <span className={styles.heading}>
                <strong><b title={project.title}>{project.title.replace(/^Agent 分镜 · \d+ 个生产段$/u, "Agent 分镜")}</b>{project.current && <small>{props.saved ? "当前" : "当前 · 未保存"}</small>}
                  <span className={styles.jumpLabel}><LocateFixed size={14} aria-hidden="true" />定位</span>
                </strong>
                <span title={"最近保存 " + dateLabel(project.updatedAt)}>{dateLabel(project.updatedAt)}<i />
                  {incomplete ? "读取不完整" : project.cardCount + " 段"}
                  {images > 0 && <span>分镜图 {images}</span>}{videos > 0 && <span>视频 {videos}/{cards.length}</span>}
                  {Number.isFinite(expires) && (expiryFirst || expires - now <= 86_400_000) &&
                    <time className={expires - now <= 86_400_000 ? styles.problem : undefined} dateTime={new Date(expires).toISOString()}>最早 {dateLabel(expires)} 到期</time>}
                  {activeCount > 0 && <span>{activeCount} 段生成中</span>}
                  {problems.length > 0 && <em>{problems.length} 段待处理</em>}
                </span>
              </span>
            </button>
            <button type="button" className={styles.expand} aria-label={(open ? "收起" : "展开") + "项目 " + project.title}
              aria-expanded={open} aria-controls={open ? regionId : undefined}
              onClick={e => {
                const heading = e.currentTarget.parentElement;
                setExpanded(toggleSet(expanded, project.id));
                if (!open) requestAnimationFrame(() => {
                  const pane = scrollRef.current;
                  if (!pane || !heading?.isConnected) return;
                  const bounds = pane.getBoundingClientRect();
                  const rect = heading.getBoundingClientRect();
                  // Only reveal the start of the contents if below the visible fold.
                  const reveal = Math.min(156, Math.max(0, bounds.height - rect.height));
                  pane.scrollTop += Math.max(0, Math.min(rect.top - bounds.top, rect.bottom + reveal - bounds.bottom));
                });
              }}>
              <ChevronDown size={16} />
            </button>
          </div>
          {open && <div className={styles.contents} id={regionId}>
            <div className={styles.bar}>
              <div className={styles.actions}>
                {ready.length > 0 && !incomplete && <button onClick={() => setSelection(selecting ? null : { id: project.id, ids: new Set() })}>
                  {selecting ? "取消选择" : "选择下载"}
                </button>}
                <span />
                {(["image", "video"] as const).map(kind => {
                  const list = historySelection(selecting ? rows : cards, checked, kind, now);
                  if (!(kind === "image" ? images : videos)) return null;
                  const label = (selecting ? "下载所选" : list.length === cards.length ? "下载全部" : "下载已完成") + mediaName(kind) + " " + list.length + (!selecting && list.length !== cards.length ? "/" + cards.length : "");
                  return <button key={kind} aria-label={label} title={kind === "video" ? label + " · 另存为" : label} className={kind === "video" ? styles.primary : undefined}
                    disabled={Boolean(busy) || incomplete || !list.length}
                    onClick={() => void download(selecting ? { ...project, cards: list } : project, kind)}>
                    <Download size={13} />{selecting ? "所选" : list.length === cards.length ? "全部" : "下载已完成"}{mediaName(kind)} {list.length}{!selecting && list.length !== cards.length ? "/" + cards.length : ""}
                  </button>;
                })}
              </div>
              {selecting ? <div className={styles.batch}>
                <label><input type="checkbox" checked={ready.every(card => checked?.has(card.id))}
                  onChange={e => setSelection({ id: project.id, ids: new Set(e.target.checked ? ready.map(c => c.id) : []) })} />全选可下载分段</label>
                <span>已选 {ready.filter(c => checked?.has(c.id)).length} 段</span>
              </div> : !incomplete && !issues && (pending.image > 0 || pending.video > 0) && <div className={styles.batch}>
                <span>{videos > 0 ? "视频完成 " + videos + " / " + cards.length : images ? "已出图 " + images + " / " + cards.length : "共 " + cards.length + " 段"}</span>
                {(["image", "video"] as const).map(kind => pending[kind] > 0 &&
                  <button key={kind} disabled={targetBlocked} onClick={() => request(project, { kind })}>
                    {kind === "video" ? <Film size={13} /> : <ImageIcon size={13} />}
                    补生成{mediaName(kind)} {project.current || (kind === "video" && requires) ? pending[kind] : ""}
                  </button>)}
              </div>}
            </div>
            {targetBlocked && !busy && <p className={styles.hint}>当前项目正在处理任务，完成后可切换项目。</p>}
            {incomplete && <p className={styles.hint}>分段未完整载入，请刷新或打开项目查看。</p>}
            {!incomplete && !rows.length && <p className={styles.hint}>项目已命名，添加口播或提示词后将在这里显示分段。</p>}
            {rows.map(card => {
              const num = shotNumber(card.order);
              const details = shotDetails(card, now);
              const opening = shotNarration(card).replace(/\s+/gu, " ").trim();
              const peerId = project.current ? currentPairs.get(card.id) : card.samePromptCardId;
              const peer = peerId ? byId.get(peerId) : undefined;
              const previewPeer = peer && peer.id !== card.id && shotState(peer, "video", now) === "可用"
                && shotState(card, "video", now) !== "可用" ? peer : undefined;
              const peerLabel = previewPeer
                ? "分段 " + previewPeer.order + " 已出片 · 提示词相同"
                : peer && !opening ? "提示词同分段 " + peer.order : "";
              const borrowed = !opening && peer ? shotNarration(peer).replace(/\s+/gu, " ").trim() : "";
              const summary = opening || (borrowed ? "原段口播 · " + borrowed : "");
              const downloadable = ready.includes(card);
              const selected = checked?.has(card.id) || false;
              return <div className={styles.row} key={card.id} data-checked={selecting && selected}>
                {selecting && <input type="checkbox" aria-label={"选择分段 " + num} disabled={!downloadable} checked={selected}
                  onChange={() => {
                    const ids = new Set(checked);
                    if (selected) ids.delete(card.id); else ids.add(card.id);
                    setSelection({ id: project.id, ids });
                  }} />}
                <div className={styles.segmentInfo}>
                  <button type="button" className={styles.segment} disabled={targetBlocked}
                    aria-label={"在工作台查看分段 " + card.order} title={["在工作台查看分段 " + card.order, summary, details].filter(Boolean).join("\n")}
                    onClick={() => onLocate(project.id, card.id)}>
                    <span>分段 {card.order}</span>
                    {summary && <small>{summary}</small>}
                    {!previewPeer && peerLabel && <small>{peerLabel}</small>}
                  </button>
                  {previewPeer && <button type="button" className={styles.previewPeer} title={peerLabel}
                    aria-label={"预览同提示词的分段 " + previewPeer.order + " 成片"}
                    onClick={() => { if (!active.current) setNotice(""); setViewer({ project, card: previewPeer, kind: "video" }); }}>
                    <Play size={13} aria-hidden="true" /> 预览分段 {previewPeer.order} 成片
                  </button>}
                </div>
                <div className={styles.pair}>
                  {(["image", "video"] as const).map(kind => {
                    const state = shotState(card, kind, now);
                    const label = mediaName(kind);
                    const candidate = canRequestMissing(card, kind) && !incomplete;
                    const waiting = candidate ? prerequisite(card, kind) : "";
                    const canCreate = candidate && !waiting;
                    const video = kind === "video";
                    if (state === "可用") return <button key={kind} className={styles.thumb} aria-label={"预览分段 " + num + " " + label}
                      onClick={() => { if (!active.current) setNotice(""); setViewer({ project, card, kind }); }}>
                      <Cover key={video ? videoKey(project.id, card) : imageKey(project.id, card)} shot={card} access={access}
                        video={video} image={!video} onUnavailable={(type, detail) => markMissing(card, type, detail)} />
                      <span>{label}</span>
                    </button>;
                    if (state === "暂不可用" && unreadable.has((video ? videoKey : imageKey)(project.id, card))) {
                      return <button key={kind} className={styles.create} title="只读取已生成的文件，不会再次生成或扣费"
                        aria-label={"分段 " + num + " 重读" + label} onClick={() => setViewer({ project, card, kind })}>
                        <RefreshCw size={15} />重读{label}
                      </button>;
                    }
                    const verb = state === "未生成" ? "生成" : "重试";
                    const caption = waiting || (canCreate ? verb + label : state === "核对中" ? "结果待确认" : state);
                    const Icon = video ? Film : ImageIcon;
                    const inspect = !canCreate && ["核对中", "已停止等待", "账单待确认", "等待超时", "失败", "排队中", "生成中"].includes(state);
                    const action = inspect ? "在工作台查看原任务" : caption;
                    return <button key={kind} className={styles.create} disabled={(!canCreate && !inspect) || targetBlocked}
                      aria-label={"分段 " + num + " " + (canCreate ? caption : label + caption)}
                      data-failed={["失败", "等待超时", "核对中", "账单待确认"].includes(state)} title={[action, details].filter(Boolean).join("\n")}
                      onClick={() => inspect ? onLocate(project.id, card.id) : request(project, { kind, cardId: card.id })}>
                      {["排队中", "生成中"].includes(state) ? <LoaderCircle className={styles.spin} size={15} /> : <Icon size={16} />}
                      {caption}
                    </button>;
                  })}
                </div>
              </div>;
            })}
          </div>}
        </section>;
      })}
      {nextOffset !== null && <button className={styles.more} disabled={loading} onClick={() => void refresh(nextOffset)}>{loading ? "读取中…" : "加载更早项目"}</button>}
    </div>
    <footer className={styles.footer}>
      {props.feedback && !notice && !busy && <div role="status">{props.feedback}</div>}
      {(notice || busy) && <div role="status">{busy ? busy + "，请保持抽屉打开" : notice}
        {!busy && retryFiles && retryFiles.owner === access.userId && <button type="button" onClick={retryFailedFiles}
          title="仅另存尚未下载的文件，不会重新生成">{retryFiles.more ? "保存下一包" : "仅补下载"} {retryFiles.failed.length} 项</button>}
        <button onClick={() => busy ? active.current?.abort() : setNotice("")}>{busy ? "取消" : "知道了"}</button></div>}
      <button disabled={Boolean(busy)} onClick={onArchive}><Images size={16} />全部作品与旧版记录<ArrowUpRight size={15} /></button>
    </footer>
    <Dialog.Root open={Boolean(intent)} onOpenChange={open => { if (!open) dismissIntent(); }}>
      {intent && quote && <Dialog.Portal>
        <Dialog.Overlay className={styles.shade} />
        <Dialog.Content className={styles.confirm}>
          <Dialog.Title>确认生成{mediaName(intent.kind)}</Dialog.Title>
          <Dialog.Description>{current.title} · {intent.cardId ? "单段生成" : "仅补齐符合条件的分段"}</Dialog.Description>
          {quote.reason ? <p role="status">{quote.reason}</p> : <>
            <p>{quote.model}</p>
            {completedPeers.length > 0 && <p role="status">分段 {completedPeers.map(c => c.order).join("、")} 已有相同提示词的成片。可先取消并预览，继续生成将按本次报价计费。</p>}
            <div className={styles.orderList}>
              {current.cards.filter(c => quote.ids.includes(c.id)).map(c =>
                <div key={c.id}><b>{shotNumber(c.order)}</b><span>{shotNarration(c) || "未填写口播文案"}</span></div>)}
            </div>
            <strong>{quote.ids.length} 段 · {quote.cost}</strong>
          </>}
          <div className={styles.decisions}>
            <Dialog.Close>取消</Dialog.Close>
            {quote.reason ? <button onClick={() => { dismissIntent(); onLocate(current.id, intent.cardId); }}>回到编辑</button>
              : <button disabled={!quote.ids.length} onClick={() => { dismissIntent(); void props.onGenerate(intent, quote); }}>确认生成</button>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>}
    </Dialog.Root>
    <Dialog.Root open={Boolean(viewer)} onOpenChange={open => { if (!open) { setViewer(null); if (!active.current) setNotice(""); } }}>
      {viewer && <Dialog.Portal>
        <Dialog.Overlay className={styles.shade} />
        <Dialog.Content className={styles.viewer} aria-describedby={undefined} onKeyDown={e => {
          if (e.target instanceof HTMLVideoElement) return;
          if (e.key === "ArrowRight") move(1);
          if (e.key === "ArrowLeft") move(-1);
        }}>
          <div><Dialog.Title>{viewer.project.title} · 分段 {shotNumber(viewer.card.order)} · {mediaName(viewer.kind)}</Dialog.Title>
            <Dialog.Close aria-label="关闭预览"><X size={19} /></Dialog.Close></div>
          <section><Preview key={viewer.card.id + viewer.kind} shot={viewer.card} kind={viewer.kind} access={access}
            onRead={detail => toggleUnreadable((viewer.kind === "video" ? videoKey : imageKey)(viewer.project.id, viewer.card), detail)} /></section>
          <div className={styles.caption}>
            <p>{notice && !busy ? <span role="status">{notice}</span> : shotDetails(viewer.card, now)}</p>
            {(["image", "video"] as const).map(kind => kind !== viewer.kind && shotState(viewer.card, kind, now) === "可用"
              && <button key={kind} onClick={() => setViewer({ ...viewer, kind })}>查看{mediaName(kind)}</button>)}
          </div>
          <div>
            <button disabled={previewIndex <= 0} onClick={() => move(-1)}><ChevronLeft size={17} />上一段</button>
            {busy ? <button className={styles.feedback} role="status" onClick={() => active.current?.abort()}>{busy} · 取消</button>
              : <button disabled={previewIndex < 0} onClick={() => { if (viewerProject && previewIndex >= 0) void download(viewerProject, viewer.kind, previewCards[previewIndex]); }}><Download size={15} />{viewer.kind === "video" ? "视频另存为" : "下载本段"}</button>}
            <button disabled={previewIndex < 0 || previewIndex >= previewCards.length - 1} onClick={() => move(1)}>下一段<ChevronRight size={17} /></button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>}
    </Dialog.Root>
  </>;
}

export function StoryboardHistoryDrawer(props: Props) {
  return <Dialog.Root open={props.open} onOpenChange={open => { if (!open) props.onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={styles.drawer}
        onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement)?.focus({ preventScroll: true }); }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (!document.activeElement?.closest(".sbw-shot-card")) document.querySelector<HTMLButtonElement>(".sbw-history-action button")?.focus({ preventScroll: true });
        }}>
        <HistoryPanel {...props} />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
