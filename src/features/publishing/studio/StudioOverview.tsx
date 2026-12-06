"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, ChevronRight, FileImage, FileText, Film, FolderInput, History, Play, Search } from "lucide-react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { StudioDialog, dateText } from "./StudioPrimitives";
import { StudioPlatformMark, historyStateGroup, historyStateLabel, platformAccountStatus, platformName } from "./StudioPresentation";
import { StudioMediaLightbox } from "./StudioMediaLightbox";
import type { PublishingStudioController, StudioDraft, StudioHistoryItem, StudioMedia, StudioPlatformKey } from "./types";
import type { PublishingPluginState } from "./usePublishingPlugin";
import styles from "./Studio.module.css";
import overview from "./StudioOverview.module.css";

const publicationTypes = [
  { key: "video", name: "视频", icon: Film },
  { key: "image", name: "图文", icon: FileImage },
  { key: "text", name: "文字", icon: FileText },
] as const;

const priorityPlatforms: StudioPlatformKey[] = ["douyin", "xhs", "wxSph"];
type RecordRow = { id: string; title: string; meta: string; date?: string; current?: boolean; thumbnail?: string; record?: StudioHistoryItem };
type Props = {
  work: PublishingStudioController;
  hasDraft: boolean;
  editor?: ReactNode;
  onStart(kind: StudioDraft["contentType"]): void;
  onContinue(): void;
  onCloseEditor(): void;
  onImport(): void;
  onOpenDraft(id: string): void;
  onCalendar(): void;
  onHistory(): void;
  pluginState: PublishingPluginState;
  onAccounts(): void;
  onPlatform(key: StudioPlatformKey, origin: DOMRect): void;
};

function formatTime(date: string) {
  const time = new Date(date);
  return Number.isNaN(time.getTime()) ? "" : time.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function OverviewSection({ title, rows, count = rows.length, empty, active, onSelect, action }: {
  title: string;
  rows: RecordRow[];
  count?: number;
  empty: string;
  active?: string;
  onSelect(row: RecordRow, trigger?: HTMLButtonElement): void;
  action?: { label: string; open(): void };
}) {
  return <section className={overview.group}>
    <header className={overview.groupHeader}>
      <h2>{title}</h2><span className={overview.count} aria-label={count + " 项"}>{count}</span>
      {action && <button type="button" className={overview.textAction} onClick={action.open}>{action.label}<ArrowRight size={13} /></button>}
    </header>
    {rows.length ? <ul>{rows.map(row => <li key={row.id}>
      <button className={overview.record} type="button" data-overview-row={row.id} aria-pressed={active === row.id} onClick={event => onSelect(row, event.currentTarget)}>
        <span className={overview.rowLead}>{row.date && row.record ? formatTime(row.date) : row.record ? <History size={16} /> : <FileText size={16} />}</span>
        <span className={overview.rowTitle}><strong>{row.title}</strong>{row.meta && <small>{row.meta}</small>}</span>
        {row.record && <span className={styles.status} data-state={row.record.state}>{historyStateLabel(row.record.state, !!row.record.url)}</span>}
        <ChevronRight size={14} className={overview.rowArrow} />
      </button>
    </li>)}</ul> : <p className={overview.groupEmpty}>{empty}</p>}
  </section>;
}

export function StudioOverview({ work, hasDraft, editor, onStart, onContinue, onCloseEditor, onImport, onOpenDraft, onCalendar, onHistory, pluginState, onAccounts, onPlatform }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [mediaPreview, setMediaPreview] = useState<{ media: StudioMedia; origin: DOMRect } | null>(null);
  const [today] = useState(() => new Date());
  const historyRequested = useRef(false);
  const importRequested = useRef<string | null>(null);
  const activeRow = useRef<HTMLButtonElement | null>(null);
  const editorTitle = useRef<HTMLHeadingElement | null>(null);
  const overviewRoot = useRef<HTMLDivElement>(null);
  const split = useRef(54);
  const [layout, setLayout] = useState(54);
  const drag = useRef<DOMRect | null>(null);
  const dates = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  const from = dates(-7).toISOString();
  const to = dates(2).toISOString();
  const importKey = work.draftSave?.savedAt ?? "overview";

  useEffect(() => {
    if (historyRequested.current) return;
    historyRequested.current = true;
    void work.loadHistory({ from, to, completeRange: true });
  }, [from, to, work]);
  useEffect(() => {
    if (work.importOpen) {
      importRequested.current = null;
      return;
    }
    if (importRequested.current === importKey) return;
    importRequested.current = importKey;
    void work.loadImport("draft");
  }, [importKey, work]);

  const historyReady = work.historyPage.range === from + "/" + to && !work.historyLoading && !work.historyPage.rangeError;
  const historyEmpty = work.historyPage.rangeError ? "读取失败，请到发布记录重试。" : "正在读取发布安排…";
  const records = historyReady ? work.history : [];
  const toRow = (record: StudioHistoryItem, scheduled = false): RecordRow => ({
    id: (scheduled ? "scheduled:" : "history:") + record.id,
    title: record.title || "未命名发布",
    meta: scheduled ? record.accountName || platformName(work, record.platform)
      : [record.accountName || platformName(work, record.platform), dateText(record.publishAt ?? record.createdAt)].filter(Boolean).join(" · "),
    date: scheduled ? record.publishAt : undefined,
    record,
  });
  const upcoming = records.filter(item => {
    const time = item.publishAt ? Date.parse(item.publishAt) : NaN;
    return time >= dates(0).getTime() && time < dates(1).getTime() && historyStateGroup(item.state) === "progress";
  }).sort((left, right) => Date.parse(left.publishAt ?? "") - Date.parse(right.publishAt ?? ""));
  const needsAttention = records.filter(item => historyStateGroup(item.state) === "verify"
    || ["failed", "failed_known", "rejected", "blocked"].includes(item.state));
  const schedule = upcoming.slice(0, 4).map(item => toRow(item, true));
  const issues = needsAttention.slice(0, 4).map(item => toRow(item));
  const drafts: RecordRow[] = hasDraft
    ? [{ id: "current", title: work.draft.title || "尚未命名的作品", meta: "当前编辑 · " + work.draft.media.length + " 个素材", current: true }]
    : work.importItems.filter(item => item.kind === "draft").slice(0, 3).map(item => ({
      id: item.id, title: item.title || "未命名草稿", meta: dateText(item.createdAt), thumbnail: item.thumbnail,
    }));
  const rows = [...drafts, ...schedule, ...issues];
  const detail = rows.find(row => row.id === selected) ?? drafts[0];
  const currentMedia = detail?.current ? work.draft.media.find(media => media.url && media.status === "ready") : undefined;
  const poster = detail?.current ? work.draft.cover?.url ?? (currentMedia?.kind === "image" ? currentMedia.url : undefined) : detail?.thumbnail;
  const displayedPlatforms = [
    ...priorityPlatforms.flatMap(key => work.platforms.filter(platform => platform.key === key)),
    ...work.platforms.filter(platform => !priorityPlatforms.includes(platform.key)),
  ].slice(0, 3);

  const editorOpen = !!editor;
  useEffect(() => {
    if (editorOpen) editorTitle.current?.focus({ preventScroll: true });
  }, [editorOpen]);

  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (!commandOpen && document.querySelector('[role="dialog"][data-state="open"]')) return;
      event.preventDefault();
      setCommandOpen(!commandOpen);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [commandOpen]);

  function select(row: RecordRow, trigger?: HTMLButtonElement) {
    if (editor && work.busy) return;
    if (trigger) activeRow.current = trigger;
    setSelected(row.id);
    if (editor) onCloseEditor();
  }

  function backToDetail() {
    onCloseEditor();
    requestAnimationFrame(() => {
      const selectedButton = overviewRoot.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"][data-overview-row]');
      const entryButton = overviewRoot.current?.querySelector<HTMLButtonElement>('[data-kind="video"], [data-testid="studio-import-button"]');
      (activeRow.current?.isConnected ? activeRow.current : selectedButton ?? entryButton)?.focus({ preventScroll: true });
    });
  }

  function resize(value: number, separator: HTMLDivElement) {
    const next = Math.round(Math.max(43, Math.min(63, value)));
    split.current = next;
    separator.parentElement?.style.setProperty("--overview-split", next + "%");
    separator.setAttribute("aria-valuenow", String(next));
  }

  const clock = today.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
  const command = (open: () => void) => {
    setCommandOpen(false);
    open();
  };

  return <div className={overview.root} data-testid="studio-overview" ref={overviewRoot}>
    <div className={overview.toolbar}>
      <div className={overview.shortcuts} role="group" aria-label="发布操作">
        {!hasDraft && publicationTypes.map(({ key, name, icon: Icon }) => <button key={key} type="button" data-kind={key} className={overview.shortcut} onClick={event => {
          activeRow.current = event.currentTarget;
          onStart(key);
        }}><Icon size={17} />发布{name}{key === "video" && <ArrowRight className={overview.actionArrow} size={13} />}</button>)}
        {hasDraft && <button type="button" className={overview.shortcut} onClick={event => {
          activeRow.current = event.currentTarget;
          onContinue();
        }}><FileText size={17} />继续编辑<ArrowRight className={overview.actionArrow} size={13} /></button>}
        <button type="button" className={overview.shortcut} data-testid={editor ? "studio-overview-import" : "studio-import-button"} onClick={onImport} disabled={!!work.busy}><FolderInput size={17} />导入作品或草稿</button>
      </div>
      <div className={overview.toolbarRight}>
        <span className={overview.date}>{clock}</span>
        <button type="button" className={overview.commandTrigger} onClick={() => setCommandOpen(true)} aria-haspopup="dialog"><Search size={16} />快速操作 <kbd>Ctrl K</kbd></button>
      </div>
    </div>
    <section className={overview.accounts} data-testid="studio-overview-accounts" aria-label="平台账号">
      <header className={overview.accountHeading}><h2>平台账号</h2>
        <button type="button" className={overview.textAction} onClick={onAccounts}>查看全部<ArrowRight size={13} /></button>
      </header>
      {displayedPlatforms.length ? <div className={overview.accountGrid}>{displayedPlatforms.map(platform => {
        const accounts = work.accounts.filter(account => account.platform === platform.key);
        const { label, state } = platformAccountStatus(platform, accounts, pluginState);
        return <button type="button" key={platform.key} className={overview.accountTile} aria-haspopup="dialog"
          data-testid={"studio-overview-platform-" + platform.key} data-state={state}
          onClick={event => onPlatform(platform.key, event.currentTarget.getBoundingClientRect())}>
          <StudioPlatformMark platform={platform.key} />
          <span className={overview.accountText}><strong>{platform.name}</strong>
            <small className={overview.accountStatus}>{label}{accounts.length > 1 ? ` · ${accounts.length} 个账号` : ""}</small></span>
          <ChevronRight size={16} className={overview.accountArrow} aria-hidden="true" />
        </button>;
      })}</div> : <p className={overview.groupEmpty}>当前没有可显示的平台。</p>}
    </section>
    <section className={overview.workspace} data-testid="studio-overview-dashboard" style={{ "--overview-split": layout + "%" } as CSSProperties} aria-label="发布工作区">
      <div className={overview.master} id="studio-overview-master">
        <OverviewSection title="继续草稿" rows={drafts} empty={work.importLoading ? "正在读取草稿…" : work.importError || "还没有已保存的草稿。"} active={detail?.id} onSelect={select} />
        <OverviewSection title="今天要发" rows={schedule} count={upcoming.length} empty={historyReady ? "今天没有待执行的排期。" : historyEmpty} active={detail?.id} onSelect={select} action={{ label: "排期日历", open: onCalendar }} />
        <OverviewSection title="近期待你处理" rows={issues} count={needsAttention.length} empty={historyReady ? "近一周没有需要处理的记录。" : historyEmpty} active={detail?.id} onSelect={select} action={{ label: "发布记录", open: onHistory }} />
      </div>
      <div role="separator" aria-label="调整列表和详情宽度" aria-controls="studio-overview-master" aria-orientation="vertical" aria-valuemin={43} aria-valuemax={63} aria-valuenow={layout} tabIndex={0}
        className={overview.divider}
        onPointerDown={event => {
          if (event.button !== 0 || !event.currentTarget.parentElement) return;
          drag.current = event.currentTarget.parentElement.getBoundingClientRect();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (!drag.current) return;
          resize(100 * (event.clientX - drag.current.left) / drag.current.width, event.currentTarget);
        }}
        onLostPointerCapture={() => { drag.current = null; setLayout(split.current); }}
        onKeyDown={event => {
          const next = { ArrowLeft: split.current - 2, ArrowRight: split.current + 2, Home: 43, End: 63 }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          resize(next, event.currentTarget);
          setLayout(split.current);
        }}
      />
      <section className={overview.inspector} aria-label="作品详情与编辑">
        {editor ? <div className={overview.inspectorState} key="editor" data-studio-inline-editor="" onKeyDown={event => {
          if (event.defaultPrevented || event.key !== "Escape" || work.busy) return;
          event.stopPropagation();
          backToDetail();
        }}>
          <header className={overview.inspectorBar}><button type="button" className={overview.textAction} onClick={backToDetail} disabled={!!work.busy}><ArrowLeft size={15} />返回详情</button><h2 ref={editorTitle} tabIndex={-1}>准备发布作品</h2></header>
          {editor}
        </div> : <div className={overview.inspectorState} key={detail?.id ?? "empty"}>
          {detail ? <>
            <header className={overview.inspectorBar}><span>{detail.record ? detail.date ? "排期详情" : "发布记录" : "草稿详情"}</span>
              {detail.record && <span className={styles.status} data-state={detail.record.state}>{historyStateLabel(detail.record.state, !!detail.record.url)}</span>}
            </header>
            <div className={overview.detailTitle}><span className={overview.detailIcon}>{detail.record ? detail.date ? <CalendarDays size={22} /> : <History size={22} /> : <FileText size={22} />}</span><div><h2>{detail.title}</h2><p>{detail.meta}</p></div></div>
            {detail.record ? <>
              <dl className={overview.facts}><div><dt>发布平台</dt><dd>{platformName(work, detail.record.platform)}</dd></div><div><dt>{detail.record.publishAt ? "计划时间" : "记录时间"}</dt><dd>{dateText(detail.record.publishAt ?? detail.record.createdAt) || "—"}</dd></div></dl>
              {detail.record.message && <p className={overview.excerpt}>{detail.record.message}</p>}
              <div className={overview.inspectorActions}>{detail.record.availableActions?.includes("refresh") && <button type="button" className={overview.textAction} disabled={!!work.busy} onClick={() => void work.refreshRecord(detail.record!.id)}>核对发布状态</button>}<button type="button" className={overview.textAction} onClick={onHistory}>打开发布记录<ArrowRight size={13} /></button></div>
            </> : <>
              {currentMedia ? <button type="button" className={overview.mediaCard} aria-label={`放大预览 ${currentMedia.name}`}
                onClick={event => setMediaPreview({ media: currentMedia, origin: event.currentTarget.getBoundingClientRect() })}>
                {poster ? <img src={poster} alt="" /> : <video src={currentMedia.url} preload="metadata" muted playsInline aria-hidden="true" />}
                {currentMedia.kind === "video" && <span className={overview.play}><Play size={21} fill="currentColor" aria-hidden="true" /></span>}
              </button> : poster && <div className={overview.mediaCard}><img src={poster} alt="草稿封面" /></div>}
              {detail.current && <><dl className={overview.facts}><div><dt>作品类型</dt><dd>{publicationTypes.find(item => item.key === work.draft.contentType)?.name}</dd></div><div><dt>已选素材</dt><dd>{work.draft.media.length} 个</dd></div></dl>
                {work.draft.body && <p className={overview.excerpt}>{work.draft.body}</p>}</>}
              <button type="button" className={overview.continue} disabled={!!work.busy} onClick={() => detail.current ? onContinue() : onOpenDraft(detail.id)}>继续编辑<ArrowRight size={15} /></button>
            </>}
          </> : <section className={overview.emptyDetail} data-testid="studio-overview-starter" aria-labelledby="studio-overview-starter-title">
            <div className={overview.emptyArtwork} aria-hidden="true">
              <img className={overview.emptyArtworkImage} data-testid="studio-overview-starter-art"
                src="/publishing/overview-starter-camera.webp" alt="" fetchPriority="high" decoding="async" draggable={false} />
            </div>
            <div className={overview.emptyCaption}>
              <div><h2 id="studio-overview-starter-title">准备一份作品</h2>
                <p>选入视频、图文或文字，再按平台完善发布信息。</p></div>
              <button type="button" className={overview.continue} onClick={event => {
                activeRow.current = event.currentTarget;
                onStart("video");
              }}>添加视频<ArrowRight size={15} aria-hidden="true" /></button>
            </div>
          </section>}
        </div>}
      </section>
    </section>
    {mediaPreview && <StudioMediaLightbox media={mediaPreview.media} cover={work.draft.cover?.url} origin={mediaPreview.origin} onClose={() => setMediaPreview(null)} />}
    {commandOpen && <StudioDialog title="快速操作" description="搜索当前概览中的作品、排期或发布操作。" onClose={() => setCommandOpen(false)} testId="studio-overview-command">
      <Command className={overview.command}>
        <CommandInput placeholder="搜索草稿、排期或发布操作" aria-label="搜索发布操作" data-studio-focus />
        <CommandList>
          <CommandEmpty>没有匹配的作品或操作。</CommandEmpty>
          {!hasDraft && publicationTypes.map(({ key, name, icon: Icon }) => <CommandItem key={key} value={"发布" + name} onSelect={() => command(() => onStart(key))}><Icon size={15} />发布{name}</CommandItem>)}
          <CommandItem value="导入作品或草稿" disabled={!!work.busy} onSelect={() => command(onImport)}><FolderInput size={15} />导入作品或草稿</CommandItem>
          {rows.map(row => <CommandItem key={row.id} value={row.title + " " + row.meta + " " + row.id} onSelect={() => command(() => select(row))}>{row.record ? <History size={15} /> : <FileText size={15} />}{row.title}<small>{row.meta}</small></CommandItem>)}
        </CommandList>
      </Command>
    </StudioDialog>}
  </div>;
}
