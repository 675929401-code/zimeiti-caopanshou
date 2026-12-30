"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CheckCheck, ChevronLeft, ChevronRight, Download, FolderOpen, Image as ImageIcon, Info, Loader2, RefreshCw, X } from "lucide-react";
import { COVER_HISTORY_LIFETIME_MS } from "@/lib/cover-history-retention";
import type { CoverGenerationTask } from "@/lib/cover-generation-attempt";
import styles from "./cover-workbench.module.css";

export type CoverPreview = { src: string; title: string; ratio: string; createdAt?: string; assetId?: string };

const dayFormat = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const timeFormat = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const stamp = (date: Date) => dayFormat.format(date) + " " + timeFormat.format(date);

// The cover headline comes from the reviewed script. Keep it intact on the
// artwork and in the library, but drop the question/hook in the narrow rail.
export function coverRecentTopic(task: Pick<CoverGenerationTask, "title" | "briefText">) {
  const clean = (value: string) => value.trim().replace(/^(?:视频文案内容|口播文案|视频文案|文案内容|文案|标题)\s*[：:]\s*/u, "")
    .replace(/[「」“”《》【】]/gu, "").trim();
  const headline = clean(task.title || "");
  const lead = clean(task.briefText || "").slice(0, 120);
  const phrases = (headline || lead).split(/[，。？！：；、,!?;:\n—]+/u);
  for (const phrase of phrases) {
    const text = phrase.trim().replace(/^(?:你知道吗|你知道|原来|没想到|到底|其实|为什么|如何|怎么|揭秘|关于)\s*/u, "");
    if (!text || /^(?:你敢信吗|谁能想到|你发现了吗|看完才知道|你知道吗|这是真的吗|真相来了)$/u.test(phrase.trim())) continue;
    const [subject, action] = text.split(/(?:到底)?(?:为什么|为何|怎么才能|怎么会|怎么|如何|究竟是|到底是)/u);
    let topic = (subject.length >= 3 || !action ? subject : subject + action.replace(/^(?:会|能|要)/u, ""))
      .replace(/(?:的时候|时|之后|的秘密|的真相|的原因|了吗|吗|呢)$/u, "").trim();
    if (topic.length < 2) continue;
    // Spoken scripts often alternate between singular and familiar pet names.
    topic = topic.replace(/^([猫狗])(?=[吃喝睡跑玩洗看叫舔跳爬])/u, "$1$1");
    return topic;
  }
  return headline || lead || "未命名封面";
}

export function CoverDetails({ task, dirty, pending }: { task: CoverGenerationTask; dirty: boolean; pending: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const date = new Date(task.createdAt);
  const expires = new Date(date.getTime() + COVER_HISTORY_LIFETIME_MS);
  const width = task.outputWidth ?? task.renderPlan?.outputSpec?.width;
  const height = task.outputHeight ?? task.renderPlan?.outputSpec?.height;
  return <div className={styles.coverDetails}>
    <div>
      <strong title={task.title}>{task.title || "未命名封面"}</strong>
      <p>{task.ratio}{width && height ? `　·　${width} × ${height} px` : ""}　·　{pending ? "预览更新中" : dirty ? "排版已修改" : stamp(date)}</p>
    </div>
    <button type="button" className={styles.detailToggle} aria-expanded={expanded} aria-controls="cover-details" onClick={() => setExpanded(!expanded)}>
      <Info size={16} />{expanded ? "收起" : "详情"}
    </button>
    <div id="cover-details" hidden={!expanded} className={styles.detailBody}>
      <dl><div><dt>保存时间</dt><dd>{stamp(date)}</dd></div><div><dt>保留至</dt><dd>{stamp(expires)}</dd></div>
        {task.modelName && <div><dt>生成模型</dt><dd>{task.modelName}</dd></div>}
        {task.resolution && <div><dt>清晰度</dt><dd>{task.resolution}</dd></div>}
      </dl>
      {task.textVerification === "unverified" && <p>标题已融入画面，请核对文字和裁切。改字需重新生成并确认费用。</p>}
    </div>
  </div>;
}

type GalleryProps = {
  tasks: CoverGenerationTask[]; current?: string; onOpen: (task: CoverGenerationTask) => void; disabled: boolean;
};

function CoverTile({ task, current, onOpen, disabled, selection, compact = false }: {
  task: CoverGenerationTask; current?: string; disabled: boolean;
  compact?: boolean;
  onOpen: GalleryProps["onOpen"]; selection?: { checked: boolean; toggle: () => void };
}) {
  const [failed, setFailed] = useState(false);
  const [original, setOriginal] = useState(false);
  const id = task.assetId!;
  const title = task.title || "未命名封面";
  const src = "/api/cover/history/content?" + new URLSearchParams({ assetId: id, ...(!original ? { view: "thumbnail" } : {}) });
  const label = `${title}（${task.ratio}）`;
  const width = task.outputWidth ?? task.renderPlan?.outputSpec?.width;
  const height = task.outputHeight ?? task.renderPlan?.outputSpec?.height;
  const created = new Date(task.createdAt);
  const shortDate = created.toDateString() === new Date().toDateString()
    ? timeFormat.format(created) : `${created.getMonth() + 1}/${created.getDate()}`;
  return <button type="button" disabled={disabled} className={styles.artwork}
    aria-label={selection ? `选择：${label}` : `查看成品与拆解：${label}`} title={`${label} · ${stamp(new Date(task.createdAt))}`}
    data-cover-asset-id={id} data-cover-history-id={task.historyRecordId}
    aria-current={!selection && current === id ? "true" : undefined} aria-pressed={selection?.checked}
    onClick={() => selection ? selection.toggle() : onOpen(task)}>
    <span className={styles.artImage}>
      {failed ? <span><ImageIcon size={18} />预览不可用</span> :
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => original ? setFailed(true) : setOriginal(true)} />}
      {selection && (compact || selection.checked) && <span aria-hidden="true" className={styles.artCheck}>{selection.checked && <Check size={11} strokeWidth={3.5} />}</span>}
    </span>
    <span className={styles.artCaption}><strong>{compact ? coverRecentTopic(task) : title}</strong>
      {compact && width && height && <small className={styles.pixelSize}>{width} × {height}</small>}
      <small>{task.ratio} · {compact ? shortDate : stamp(created)}</small>
    </span>
    <ChevronRight aria-hidden="true" className={styles.historyArrow} size={16} />
  </button>;
}

export function CoverHistoryLibrary({ modeLabel, tasks, current, disabled, onOpen, selecting, setSelecting, onSave, hasNext, loading, error, refresh, more, children }: GalleryProps & {
  modeLabel: string; selecting: boolean; setSelecting: (value: boolean) => void;
  onSave: (items: CoverGenerationTask[]) => Promise<boolean>;
  hasNext: boolean; loading: boolean; error: string; refresh: () => void; more: () => void; children?: React.ReactNode;
}) {
  const [ids, setIds] = useState<string[]>([]);
  const [first, setFirst] = useState(0);
  const [date, setDate] = useState("");
  const [search, setSearch] = useState("");
  const selected = tasks.filter(t => ids.includes(t.assetId!));
  const dates = [...new Set(tasks.map(t => dayFormat.format(new Date(t.createdAt))))];
  const activeDate = date && dates.includes(date) ? date : "";
  const query = search.trim().toLowerCase();
  const list = tasks.filter(t => (!activeDate || dayFormat.format(new Date(t.createdAt)) === activeDate)
    && (!query || [t.title, t.briefText, t.ratio].some(value => value?.toLowerCase().includes(query))));
  const all = list.length > 0 && list.every(t => ids.includes(t.assetId!));
  const size = 20;
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(pages - 1, Math.floor(first / size));
  const start = page * size;
  const visible = list.slice(start, start + size);
  const morePages = page + 1 < pages;
  const toggleAll = () => {
    const visibleIds = list.map(t => t.assetId!);
    setIds(previous => all ? previous.filter(id => !visibleIds.includes(id)) : [...new Set([...previous, ...visibleIds])]);
  };
  const done = () => { setSelecting(false); setIds([]); };
  function next() {
    if (morePages) setFirst(start + size);
    else if (hasNext && !loading) {
      // A partial last page can fill up as more records arrive.
      if (!activeDate && !query) setFirst(list.length);
      more();
    }
  }
  const tile = (task: CoverGenerationTask) => {
    const id = task.assetId!;
    return <CoverTile key={id} task={task} current={current} disabled={disabled} onOpen={onOpen}
      selection={selecting ? { checked: ids.includes(id), toggle: () => {
        setIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
      } } : undefined} />;
  };
  return <section id="cover-library" className={styles.filmstrip} aria-label={modeLabel + "历史作品"}
    >
    <input aria-label="搜索已加载的封面" type="search" placeholder="搜索已加载的标题、原文或比例" value={search}
      onChange={event => { setSearch(event.target.value); setFirst(0); }} />
    <div className={styles.filmTools}>
      {selecting ? <>
        <strong aria-live="polite">已选 {selected.length} 张</strong>
        <button type="button" disabled={disabled || !list.length || loading} onClick={toggleAll}>
          {all ? "取消全选" : query ? "选匹配项" : activeDate ? "选当天" : hasNext ? "选已加载" : "全选"}</button>
        <button type="button" disabled={disabled} onClick={done}>取消</button>
        <button type="button" className={styles.batchSave} disabled={!selected.length || disabled || loading}
          onClick={async () => { if (await onSave(selected)) done(); }}><Download size={14} />
          {selected.length > 1 ? "打包另存为…" : "另存为…"}</button>
      </> : <>
        <h2>{list.length}{hasNext ? "+" : ""} 张</h2><span>保留 15 天</span>
        <button type="button" aria-label="刷新历史" title="刷新历史" onClick={refresh} disabled={loading || disabled}>
          <RefreshCw size={14} className={loading ? styles.spinning : undefined} /></button>
        {tasks.length > 0 && <button type="button" onClick={() => { setIds([]); setSelecting(true); }} disabled={disabled}><CheckCheck size={15} />多选</button>}
      </>}
    </div>
    {error && <p role="alert" className={styles.inlineError}>{error} <button type="button" disabled={loading || disabled} onClick={hasNext ? more : refresh}>重试</button></p>}
    {!list.length && !error && !loading && <p className={styles.filmEmpty}>{query ? "已加载的作品中没有匹配项" : "暂无" + modeLabel + "作品"}</p>}
    {visible.length > 0 && <div className={styles.filmGrid}>
      {visible.map(tile)}
    </div>}
    {loading && !tasks.length && <p role="status" className={styles.filmEmpty}>正在读取作品…</p>}
    {(pages > 1 || hasNext || activeDate || dates.length > 1) && <div className={styles.filmPaging}>
      {dates.length > 1 ? <select aria-label="筛选已加载的日期" value={activeDate} onChange={event => { setDate(event.target.value); setFirst(0); }}>
        <option value="">全部日期</option>
        {dates.map(day => <option key={day} value={day}>{day}</option>)}
      </select> : <span>{list.length}{hasNext ? "+" : ""} 张</span>}
      <button type="button" aria-label="上一页作品" disabled={!page || loading} onClick={() => setFirst(start - size)}><ChevronLeft size={15} /></button>
      <span aria-live="polite">{page + 1} / {pages}{hasNext ? "+" : ""}</span>
      <button type="button" disabled={loading || !morePages && !hasNext} aria-label={morePages || !hasNext ? "下一页作品" : "加载更多"} onClick={next}>
        {loading ? <Loader2 size={15} className={styles.spinning} /> : !morePages && hasNext ? "更多" : <ChevronRight size={15} />}</button>
    </div>}
    {!selecting && <div className={styles.unfinished}>{children}</div>}
  </section>;
}

export function CoverDownloadFallback({ filename, decide }: { filename: string; decide: (allow: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className={styles.saveSheet} aria-labelledby="cover-save-title" onCancel={() => decide(false)}>
    <FolderOpen size={29} aria-hidden="true" />
    <h2 id="cover-save-title">选择保存位置</h2>
    <strong>{filename}</strong>
    <p>当前浏览器无法打开系统“另存为”窗口。可在浏览器的下载设置中开启“下载前询问保存位置”，或使用桌面版 Edge、Chrome 打开本页。</p>
    <p>继续将按浏览器的下载设置保存，可在下载记录中找到文件。</p>
    <footer><button autoFocus type="button" onClick={() => decide(false)}>取消</button>
      <button type="button" className={styles.download} data-workbench-action="primary" onClick={() => decide(true)}>使用浏览器下载</button>
    </footer>
  </dialog>;
}

export function CoverZoomPreview({ item, onClose, action, status }: {
  item: CoverPreview; onClose: () => void; action?: React.ReactNode; status?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
    closeRef.current?.focus({ preventScroll: true });
    return () => { dialog?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    if (!item.createdAt) return;
    const expires = Date.parse(item.createdAt) + COVER_HISTORY_LIFETIME_MS;
    if (!Number.isFinite(expires)) return;
    const closeWhenExpired = () => { if (Date.now() >= expires) onClose(); };
    const timer = window.setTimeout(closeWhenExpired, Math.max(0, expires - Date.now() + 1));
    document.addEventListener("visibilitychange", closeWhenExpired);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", closeWhenExpired); };
  }, [item.createdAt, onClose]);
  return <dialog ref={ref} className={styles.zoomDialog} aria-label="封面大图预览" onCancel={onClose}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.zoomTools}><span>{item.title} · {item.ratio}</span>
      {action}
      <button ref={closeRef} type="button" aria-label="关闭大图预览" onClick={onClose}><X size={20} /></button>
    </div>
    {item.assetId && status && <div role="status" className={styles.zoomStatus}>{status}</div>}
    <div className={styles.zoomStage} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      {failed ? <p role="alert">原图暂时无法读取</p> :
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.src} alt={item.title} onError={() => setFailed(true)} />}
    </div>
  </dialog>;
}

export function CoverRecentRail({ tasks, current, disabled, onOpen, loading, error, onExpand, selecting, setSelecting, onSave }: GalleryProps & {
  loading: boolean; error?: string; onExpand: () => void;
  selecting: boolean; setSelecting: (value: boolean) => void;
  onSave: (items: CoverGenerationTask[]) => Promise<boolean>;
}) {
  const [ids, setIds] = useState<string[]>([]);
  const recent = tasks.slice(0, 20);
  const selected = recent.filter(t => ids.includes(t.assetId!));
  const all = recent.length > 0 && selected.length === recent.length;
  const close = () => { setIds([]); setSelecting(false); };
  return <aside className={styles.recentRail} aria-label="最近封面" onKeyDown={event => {
    if (event.key === "Escape" && selecting && !disabled) { event.preventDefault(); close(); }
  }}>
    <div className={styles.railHeading}>
      <h2 className={styles.recentTitle} title="保留 15 天">最近作品</h2>
      {(recent.length > 0 || selecting) && <button type="button" disabled={disabled}
        onClick={() => { setIds([]); setSelecting(!selecting); }}>{selecting ? "取消" : "多选"}</button>}
    </div>
    {selecting && <div className={styles.railTools}>
      <span aria-live="polite">已选 {selected.length} 张</span>
      <button type="button" disabled={disabled || loading || !recent.length} onClick={() => setIds(all ? [] : recent.map(t => t.assetId!))}>
        {all ? "取消全选" : "全选"}
      </button>
    </div>}
    <div className={styles.filmGrid}>
      {recent.map(task => <CoverTile compact key={task.assetId} task={task} current={current} disabled={disabled} onOpen={onOpen}
        selection={selecting ? { checked: ids.includes(task.assetId!), toggle: () => {
          const id = task.assetId!;
          setIds(previous => previous.includes(id) ? previous.filter(i => i !== id) : [...previous, id]);
        } } : undefined} />)}
      {error ? <button type="button" disabled={disabled} onClick={onExpand}>查看加载问题</button>
        : !tasks.length && <p>{loading ? "正在读取…" : "暂无作品"}</p>}
    </div>
    {selecting ? <button type="button" className={styles.railSave} disabled={disabled || loading || !selected.length}
      onClick={async () => { if (await onSave(selected)) close(); }}>
      <Download size={14} />{selected.length > 1 ? "打包另存为…" : "另存为…"}
    </button> : <button type="button" className={styles.allHistory} disabled={disabled} onClick={onExpand}>
      近 15 天作品 <ChevronRight size={13}/></button>}
  </aside>;
}
