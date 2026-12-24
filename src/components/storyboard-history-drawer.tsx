"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AlertCircle, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Film, ImageIcon, Images, LoaderCircle, Play, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StoryboardProjectSummary } from "@/lib/storyboard-project-contract";
import {
  buildShotArchive, currentShots, hasHistoryContent, historyCover, mediaName, needsAttention, orderedShots, shotFile, shotNumber, shotState,
  type HistoryShot, type ShotMedia,
} from "@/lib/storyboard-history-export";
import { historyImage, readShotFile, videoTicket, type HistoryAccess } from "@/lib/storyboard-history-media";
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
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const { id, order, imageStatus, videoStatus, imageUrl, imageAssetId, videoTaskId, imageRecordId } = shot;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const item = { id, order, imageStatus, videoStatus, imageUrl, imageAssetId, videoTaskId, imageRecordId };
    let objectUrl = "";
    setSource("");
    setError(false);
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
    })().catch(() => { if (!signal.aborted) setError(true); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [enabled, id, kind, imageStatus, videoStatus, order, imageUrl, imageAssetId, videoTaskId, imageRecordId, access, retry]);
  return { source, error, fail: () => setError(true), retry: () => setRetry(v => v + 1) };
}

function imageKey(projectId: string, shot: HistoryShot) {
  return JSON.stringify([projectId, shot.id, shot.imageRecordId || shot.imageAssetId || shot.imageUrl]);
}

function videoKey(projectId: string, shot: HistoryShot) {
  return JSON.stringify([projectId, shot.id, "video", shot.videoTaskId]);
}

function Cover({ shot, access, video, image, onUnavailable }: {
  shot: HistoryShot; access: HistoryAccess; video: boolean; image: boolean; onUnavailable: (kind: ShotMedia) => void;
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
    if (video && !poster && frame.error) onUnavailable("video");
    else if (!video && image && fallback.error) onUnavailable("image");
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

function Preview({ shot, kind, access }: { shot: HistoryShot; kind: ShotMedia; access: HistoryAccess }) {
  const media = useMediaUrl(shot, kind, access, true);
  if (media.error) return <button className={styles.retry} onClick={media.retry}><RefreshCw size={16} /> 预览暂不可用，点击重试</button>;
  if (!media.source) return <LoaderCircle className={styles.spin} aria-label="正在加载预览" />;
  return kind === "video"
    ? <video src={media.source} controls autoPlay playsInline controlsList="nodownload" onError={media.fail} />
    : <img src={media.source} alt={`分段 ${shotNumber(shot.order)} 分镜图`} onError={media.fail} />;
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
  const [expanded, setExpanded] = useState(() => new Set<string>(props.initialIntent ? [current.id] : []));
  const [fullText, setFullText] = useState(() => new Set<string>());
  const [selection, setSelection] = useState<{ id: string; ids: Set<string> } | null>(null);
  const [localIntent, setLocalIntent] = useState<HistoryIntent>();
  useEffect(() => {
    if (props.initialIntent) setExpanded(before => before.has(current.id) ? before : new Set([...before, current.id]));
  }, [current.id, props.initialIntent]);
  const intent = localIntent || props.initialIntent;
  const quote = intent ? props.quote(intent) : null;
  const dismissIntent = () => { setLocalIntent(undefined); props.onConsumeIntent(); };
  const request = (project: Project, action: HistoryIntent) => {
    if (project.current) setLocalIntent(action);
    else onLocate(project.id, undefined, action);
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<{ project: Project; card: HistoryShot; kind: ShotMedia } | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [unreadable, setUnreadable] = useState(() => new Set<string>());
  const toggleUnreadable = (key: string, failed: boolean) => setUnreadable(previous => {
    if (previous.has(key) === failed) return previous;
    const next = new Set(previous);
    if (failed) next.add(key);
    else next.delete(key);
    return next;
  });
  const active = useRef<AbortController | null>(null);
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
  const term = query.trim().toLowerCase();
  const matches = groups.filter(group => (group.title.toLowerCase().includes(term)
    || group.cards.some(card => shotNarration(card).toLowerCase().includes(term)))
    && (!issues || group.cards.some(card => needsAttention(card, now))));
  const viewerProject = viewer && groups.find(p => p.id === viewer.project.id);
  const previewCards = viewer && viewerProject ? viewerProject.cards.filter(c => shotState(c, viewer.kind, now) === "可用") : [];
  const previewIndex = previewCards.findIndex(c => c.id === viewer?.card.id &&
    (viewer.kind === "image" ? imageKey : videoKey)(viewer.project.id, c) === (viewer.kind === "image" ? imageKey : videoKey)(viewer.project.id, viewer.card));
  const move = (offset: number) => {
    const next = previewCards[previewIndex + offset];
    if (viewer && next) setViewer({ ...viewer, card: next });
  };

  async function download(project: Project, kind: ShotMedia, single?: HistoryShot) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setNotice("");
    try {
      if (single) setBusy("正在读取分段 " + shotNumber(single.order));
      const archive = single ? await readShotFile(single, project.title, kind, access, signal).then(file => ({
        blob: file.blob, filename: shotFile(single.order, project.title, kind, file.extension), count: 1, missing: [] as string[],
      })) : await buildShotArchive({
        title: project.title, cards: project.cards, kind, signal,
        progress: (i, total) => setBusy(`正在打包${mediaName(kind)}  ${i} / ${total}`),
        read: card => readShotFile(card, project.title, kind, access, signal),
      });
      signal.throwIfAborted();
      const link = document.createElement("a");
      const url = URL.createObjectURL(archive.blob);
      link.href = url;
      link.download = archive.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const missing = archive.missing;
      const message = missing.length ? `，未包含 ${missing.slice(0, 4).join("、")}${missing.length > 4 ? " 等" : ""}，详见分段清单` : "";
      setNotice(single ? `已发起下载 · ${archive.filename}` : `已发起下载 · ${archive.count} ${kind === "image" ? "张分镜图" : "段视频"}${message}`);
    } catch (err) {
      setNotice(signal.aborted ? "已取消下载" : single ? "文件读取失败，请刷新后再试" : err instanceof Error && /分段编号有冲突|没有可下载/.test(err.message) ? err.message : "打包失败，请重试");
    } finally {
      active.current = null;
      setBusy("");
    }
  }

  return <>
    <header className={styles.header}>
      <div className={styles.titleBar}>
        <Dialog.Title>创作历史</Dialog.Title>
        <button aria-label="刷新历史" disabled={loading} onClick={() => { setUnreadable(new Set()); void refresh(); }}><RefreshCw size={16} className={loading ? styles.spin : ""} /></button>
        <Dialog.Close aria-label="关闭历史"><X size={20} /></Dialog.Close>
      </div>
      <div className={styles.tools}>
        <label><Search size={16} /><input type="search" placeholder="搜索项目或口播原文" aria-label="搜索项目" value={query} onChange={e => { setQuery(e.target.value); setSelection(null); if (scrollRef.current) scrollRef.current.scrollTop = 0; }} /></label>
        <button aria-pressed={issues} onClick={() => { setIssues(!issues); setSelection(null); if (scrollRef.current) scrollRef.current.scrollTop = 0; }}>
          {issues ? <Check size={15} /> : <AlertCircle size={15} />}只看失败
        </button>
      </div>
      <Dialog.Description className={styles.description}>视频保留 72 小时，请及时下载。</Dialog.Description>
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
        const images = historySelection(cards, null, "image", now).length;
        const videos = historySelection(cards, null, "video", now).length;
        const problems = cards.filter(card => needsAttention(card, now));
        const rows = issues ? problems : cards;
        const ready = rows.filter(c => shotState(c, "video", now) === "可用" || shotState(c, "image", now) === "可用");
        const selecting = selection?.id === project.id;
        const checked = selecting ? selection.ids : null;
        const incomplete = project.incomplete;
        const cover = historyCover(cards, now);
        const markMissing = (card: HistoryShot, type: ShotMedia) =>
          toggleUnreadable((type === "video" ? videoKey : imageKey)(project.id, card), true);
        const activeCount = cards.filter(c => [c.videoStatus, c.imageStatus].some(s => ["queued", "running"].includes(s))).length;
        const targetBlocked = Boolean(busy || (!project.current && blocked));
        const requires = open ? props.videoRequirements(project.id, project.videoModelId) : undefined;
        const prerequisite = (card: HistoryShot, kind: ShotMedia) => {
          if (kind === "image") return (card.hasImagePrompt ?? Boolean(card.imagePrompt?.trim())) ? "" : "待填提示词";
          if (requires?.image && shotState(card, "image", now) !== "可用") return "待分镜图";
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
        const lead = cards.map(shotNarration).find(Boolean);
        return <section className={styles.group} key={project.id} data-open={open}>
          <button className={styles.summary} aria-expanded={open} aria-controls={open ? regionId : undefined}
            onClick={e => {
              const heading = e.currentTarget;
              setExpanded(toggleSet(expanded, project.id));
              if (!open) requestAnimationFrame(() => {
                const pane = scrollRef.current;
                if (!pane || !heading.isConnected) return;
                const bounds = pane.getBoundingClientRect();
                const rect = heading.getBoundingClientRect();
                // Only reveal the start of the contents if below the visible fold.
                const reveal = Math.min(156, Math.max(0, bounds.height - rect.height));
                pane.scrollTop += Math.max(0, Math.min(rect.top - bounds.top, rect.bottom + reveal - bounds.bottom));
              });
            }}>
            {cover ? <Cover key={imageKey(project.id, cover) + videoKey(project.id, cover)} shot={cover} access={access}
              video={shotState(cover, "video", now) === "可用"} image={shotState(cover, "image", now) === "可用"}
              onUnavailable={kind => markMissing(cover, kind)} /> : <span className={styles.cover}><Images size={19} /></span>}
            <span className={styles.heading}>
              <strong><b title={project.title}>{project.title}</b>{project.current && <small>{props.saved ? "当前" : "当前 · 未保存"}</small>}</strong>
              {lead && <span className={styles.lead}>{lead}</span>}
              <span title={"最近保存 " + dateLabel(project.updatedAt)}>{dateLabel(project.updatedAt)}<i />
                {incomplete ? "读取不完整" : project.cardCount + " 段"}
                {images > 0 && <span>分镜图 {images}</span>}{videos > 0 && <span>视频 {videos}</span>}
                {activeCount > 0 && <span>{activeCount} 段生成中</span>}
                {problems.length > 0 && <em>{problems.length} 段失败</em>}
              </span>
            </span>
            <ChevronDown size={16} />
          </button>
          {open && <div className={styles.contents} id={regionId}>
            <div className={styles.bar}>
              <div className={styles.actions}>
                <button className={styles.edit} onClick={() => onLocate(project.id)} disabled={targetBlocked}>
                  {project.current ? "回到编辑" : "继续编辑"}<ArrowUpRight size={13} />
                </button>
                {ready.length > 0 && !incomplete && <button onClick={() => setSelection(selecting ? null : { id: project.id, ids: new Set() })}>
                  {selecting ? "取消选择" : "选择下载"}
                </button>}
                <span />
                {(["image", "video"] as const).map(kind => {
                  const list = historySelection(selecting ? rows : cards, checked, kind, now);
                  if (!(kind === "image" ? images : videos)) return null;
                  const label = (selecting ? "下载所选" : "下载全部") + mediaName(kind) + " " + list.length;
                  return <button key={kind} aria-label={label} title={label} className={kind === "video" ? styles.primary : undefined}
                    disabled={Boolean(busy) || incomplete || !list.length}
                    onClick={() => void download(selecting ? { ...project, cards: list } : project, kind)}>
                    <Download size={13} />{selecting ? "所选" : "全部"}{mediaName(kind)} {list.length}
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
              const narration = shotNarration(card);
              const downloadable = ready.includes(card);
              const selected = checked?.has(card.id) || false;
              const textKey = JSON.stringify([project.id, card.id]);
              const full = fullText.has(textKey);
              return <div className={styles.row} key={card.id} data-checked={selecting && selected}>
                {selecting && <input type="checkbox" aria-label={"选择分段 " + num} disabled={!downloadable} checked={selected}
                  onChange={() => {
                    const ids = new Set(checked);
                    if (selected) ids.delete(card.id); else ids.add(card.id);
                    setSelection({ id: project.id, ids });
                  }} />}
                <div className={styles.meta}>
                  <div>
                    <strong>分段 {num}</strong>
                    {shotState(card, "video", now) === "可用" && card.videoExpiresAt &&
                      <time className={Date.parse(card.videoExpiresAt) - now <= 86_400_000 ? styles.problem : undefined}
                        dateTime={card.videoExpiresAt}>{dateLabel(card.videoExpiresAt)} 到期</time>}
                    <button className={styles.locate} aria-label={"定位分段 " + num} disabled={targetBlocked}
                      onClick={() => onLocate(project.id, card.id)}>定位<ChevronRight size={13} /></button>
                  </div>
                  {(card.imageWaitStopped !== undefined || (card.imageStatus === "failed" && card.imageBillingState === "not_charged")) && <p className={styles.muted}>
                    {card.imageStatus === "cancelled" ? "图片已终止" : card.imageStatus === "done" ? "停止等待后已出图"
                      : card.imageStatus === "failed" && !card.imageRetryBlocked ? (card.imageWaitStopped !== undefined ? "停止等待后未交付" : "图片未交付")
                        : card.imageWaitStopped ? "已停止等待 · 原单核对中" : "已恢复查看 · 原单核对中"}
                    {card.imageBillingState === "not_charged" ? " · 未扣费"
                      : card.imageBillingState === "settled" && typeof card.imagePriceCharged === "number" ? " · 已结算 ¥" + card.imagePriceCharged.toFixed(2) : ""}
                  </p>}
                  {card.videoMonitoringPaused && ["queued", "running"].includes(card.videoStatus) &&
                    <p className={styles.muted}>视频已停止等待 · 原单仍在追踪</p>}
                  {narration ? <button className={styles.copy} aria-expanded={full} title={full ? "收起口播原文" : narration}
                    aria-label={(full ? "收起" : "展开") + "分段 " + num + " 口播原文"} onClick={() => setFullText(toggleSet(fullText, textKey))}>
                    <span>{narration}</span>
                  </button> : <p className={styles.muted}>未填写口播文案</p>}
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
                        video={video} image={!video} onUnavailable={type => markMissing(card, type)} />
                      <span>{label}</span>
                    </button>;
                    const verb = state === "未生成" ? "生成" : "重试";
                    const caption = waiting || (canCreate ? verb + label : state === "未生成" ? "待核对" : state);
                    const Icon = video ? Film : ImageIcon;
                    return <button key={kind} className={styles.create} disabled={!canCreate || targetBlocked}
                      aria-label={"分段 " + num + " " + (canCreate ? caption : label + caption)}
                      data-failed={state === "失败"} title={caption}
                      onClick={() => request(project, { kind, cardId: card.id })}>
                      {["排队中", "生成中", "核对中"].includes(state) ? <LoaderCircle className={styles.spin} size={15} /> : <Icon size={16} />}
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
      {(notice || busy) && <div role="status">{busy ? busy + "，请保持抽屉打开" : notice}<button onClick={() => busy ? active.current?.abort() : setNotice("")}>{busy ? "取消" : "知道了"}</button></div>}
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
          <section><Preview key={viewer.card.id + viewer.kind} shot={viewer.card} kind={viewer.kind} access={access} /></section>
          <div className={styles.caption}>
            <p>{shotNarration(viewer.card) || "未填写口播文案"}</p>
            {(["image", "video"] as const).map(kind => kind !== viewer.kind && shotState(viewer.card, kind, now) === "可用"
              && <button key={kind} onClick={() => setViewer({ ...viewer, kind })}>查看{mediaName(kind)}</button>)}
          </div>
          <div>
            <button disabled={previewIndex <= 0} onClick={() => move(-1)}><ChevronLeft size={17} />上一段</button>
            {busy || notice ? <button className={styles.feedback} role="status" onClick={() => busy ? active.current?.abort() : setNotice("")}>{busy ? busy + " · 取消" : notice}</button>
              : <button disabled={previewIndex < 0} onClick={() => { if (viewerProject && previewIndex >= 0) void download(viewerProject, viewer.kind, previewCards[previewIndex]); }}><Download size={15} />下载本段</button>}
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
