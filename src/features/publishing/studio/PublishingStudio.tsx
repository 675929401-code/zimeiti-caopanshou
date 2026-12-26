"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, BookOpen, CalendarDays, CircleAlert, History, Info, LayoutGrid, Loader2, Plus, RefreshCw, Send, Users, X } from "lucide-react";
import { AppScopedLink } from "@/components/app-scoped-link";
import { handlePlatformBrandLogoError, platformBrandLogoUrl, usePlatformBranding } from "@/hooks/use-platform-branding";
import { usePublishingStudio } from "./usePublishingStudio";
import type { StudioDraft, StudioPlatformKey } from "./types";
import { StudioDialog } from "./StudioPrimitives";
import { StudioComposer } from "./StudioComposer";
import { StudioHistoryPanel } from "./StudioHistoryPanel";
import { StudioCalendar } from "./StudioCalendar";
import { AccountsPanel, ImportDialog, PluginStatusPanel } from "./StudioAuxiliary";
import { usePublishingPlugin } from "./usePublishingPlugin";
import { StudioPublishDialogs } from "./StudioPublishDialogs";
import { StudioOverview } from "./StudioOverview";
import styles from "./Studio.module.css";
type View = "overview" | "compose" | "accounts" | "history" | "calendar";
const entries = [
  { key: "overview", label: "发布概览", icon: LayoutGrid },
  { key: "compose", label: "新建发布", icon: Plus },
  { key: "calendar", label: "排期日历", icon: CalendarDays },
  { key: "history", label: "发布记录", icon: History },
  { key: "accounts", label: "平台账号", icon: Users },
] as const;
function resolveView(tab: string | null): View {
  return entries.find(entry => entry.key === tab)?.key ?? "overview";
}
const descriptions: Record<View, string> = { overview: "从同一个工作台准备作品，发到多个平台。", compose: "准备素材和文案，再为各账号检查发布要求。", calendar: "按日期查看发布安排，继续处理原任务。", history: "查看发布进度、平台回执与需要你继续处理的任务。", accounts: "管理创作账号与授权。使用浏览器插件前，请在当前浏览器登录对应平台。" };

export function PublishingStudio({ initialTab = "overview" }: { initialTab?: string }) {
  const work = usePublishingStudio();
  const plugin = usePublishingPlugin();
  const viewport = useRef<HTMLDivElement>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const branding = usePlatformBranding(), logo = platformBrandLogoUrl(branding, "square");
  const [view, setView] = useState<View>(() => resolveView(initialTab));
  const [step, setStep] = useState(1);
  const [resetOpen, setResetOpen] = useState(false);
  const [overviewEditor, setOverviewEditor] = useState(false);
  const [overviewAccount, setOverviewAccount] = useState<{ key: StudioPlatformKey; origin: DOMRect } | null>(null);
  const overviewPlatform = work.platforms.find(platform => platform.key === overviewAccount?.key);
  const { loadHistory } = work;
  useEffect(() => {
    const restoreView = () => {
      setOverviewAccount(null);
      setView(resolveView(new URL(window.location.href).searchParams.get("tab")));
      viewport.current?.scrollTo({ top: 0, behavior: "instant" });
      requestAnimationFrame(() => pageTitle.current?.focus({ preventScroll: true }));
    };
    window.addEventListener("popstate", restoreView);
    return () => window.removeEventListener("popstate", restoreView);
  }, []);
  useEffect(() => { if (view === "history" && work.session.authenticated) void loadHistory(); }, [view, work.session.authenticated, loadHistory]);
  const hasDraft = !!(work.draft.media.length || work.draft.title.trim() || work.draft.body.trim());
  const navigate = (next: View) => {
    if (next === view) return;
    setView(next);
    const url = new URL(window.location.href);
    if (next === "overview") url.searchParams.delete("tab"); else url.searchParams.set("tab", next);
    window.history.pushState(null, "", url);
    viewport.current?.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() => pageTitle.current?.focus({ preventScroll: true }));
  };
  function openOverviewEditor() {
    setStep(1);
    setOverviewEditor(true);
  }
  function start(kind: StudioDraft["contentType"]) {
    if (!hasDraft) work.patchDraft({ contentType: kind });
    openOverviewEditor();
  }
  return <div ref={viewport} className={styles.root} data-testid="publishing-studio" data-publishing-studio="true">
    <aside className={styles.sidebar} aria-label="发布门户导航">
      <div className={styles.portalIdentity} data-testid="studio-brand"><span className={styles.portalLogo} data-testid="studio-brand-logo" aria-hidden="true">{logo ? <img src={logo} alt="" onError={event => handlePlatformBrandLogoError(event, branding)} /> : branding.brand.name.slice(0,1)}</span><strong>发布工作台</strong></div>
      <AppScopedLink href="/" className={styles.returnMain} data-testid="studio-return-main"><ArrowLeft aria-hidden="true" size={16} />返回主页</AppScopedLink>
      <nav className={styles.sideNav} aria-label="工作台功能" style={{ "--studio-nav-index": entries.findIndex(entry => entry.key === view) } as CSSProperties}><span className={styles.sideNavIndicator} aria-hidden="true" />{entries.map(entry => <button type="button" key={entry.key} aria-current={view === entry.key ? "page" : undefined} className={styles.sideNavItem} data-testid={entry.key === "overview" || entry.key === "calendar" ? `studio-nav-${entry.key}` : `studio-${entry.key}-tab`} onClick={() => navigate(entry.key)}><entry.icon size={18} strokeWidth={1.7} /><span>{entry.label}</span>{entry.key === "compose" && hasDraft && <i className={styles.draftDot} aria-label="有本次编辑内容" />}</button>)}</nav>
      <div className={styles.sidebarBottom}><PluginStatusPanel state={plugin.state} version={plugin.version} onCheck={() => void plugin.check()} /><div className={styles.cashBalance} data-testid="studio-cash-footer"><div className={styles.cashBalanceHead}><span>现金余额</span><strong>{work.session.cashBalance !== undefined ? `¥${work.session.cashBalance.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : work.session.loading ? "读取中…" : "—"}</strong><AppScopedLink href="/recharge" prefetch={false} className={styles.cashRecharge}>充值</AppScopedLink></div></div></div>
    </aside>
    <main className={styles.main}>
      <div className={styles.pageHeading} data-view={view} key={view}><div><h1 ref={pageTitle} tabIndex={-1}>{entries.find(entry => entry.key === view)?.label}</h1>{view !== "overview" && <p>{descriptions[view]}</p>}
        {view === "compose" && step < 3 && work.publishing?.executionEnabled === false && (
          <p className={styles.composeAvailability} data-testid="studio-publish-notice" data-execution="disabled" role="status">
            <Info size={14} aria-hidden="true" />当前仅可保存草稿，暂不能提交发布。
          </p>
        )}
      </div>{view === "accounts" && <AppScopedLink href="/plugin-guide" target="_blank" rel="noopener" className={styles.accountTopGuide} data-testid="studio-plugin-guide-link"><BookOpen size={14} />插件安装教程</AppScopedLink>}{(view === "history" || view === "compose") && <div className={styles.headingActions}>{view === "compose" && <><button type="button" className={styles.quietButton} onClick={() => setResetOpen(true)} disabled={!!work.busy || !hasDraft}>清空新建</button></>}{view === "history" && <button type="button" className={styles.button} disabled={!!work.busy || !work.session.authenticated || work.workspace.loading} onClick={() => void work.loadHistory()}><RefreshCw size={15} />刷新记录</button>}</div>}</div>
      {(work.error || work.notice || work.session.error) && <div className={styles.banner} data-tone={work.error || work.session.error ? "error" : "info"} role={work.error || work.session.error ? "alert" : "status"}>{work.error || work.session.error ? <CircleAlert size={17} /> : <Info size={17} />}<span>{work.error || work.session.error || work.notice}</span><button type="button" className={styles.iconButton} aria-label="关闭提示" onClick={work.dismissMessage}><X size={16} /></button></div>}
      {work.busy && <div className={styles.banner} data-tone="info" role="status" data-testid="studio-action-progress"><Loader2 size={17} className={styles.spin} /><span>{work.busy}…</span></div>}
      {work.pending && <div className={styles.banner} data-tone="warning"><History size={17} /><span>上一笔发布结果需要核对。核对完成后再继续新发布。</span><button type="button" className={styles.smallButton} disabled={!!work.busy} onClick={() => void work.recoverPending()}>核对原发布</button></div>}
      {work.session.loading || work.session.authenticated && work.workspace.loading && !work.workspace.ready ? <div className={styles.loading} role="status" data-testid="studio-workspace-loading"><Loader2 size={20} className={styles.spin} />正在读取发布服务…</div> : !work.session.authenticated ? <div className={styles.emptyView}><Send size={36} /><h2>登录后开始发布</h2><p>使用左侧“返回主页”登录，账号与现金余额会同步到这里。</p></div> : !work.workspace.ready ? <div className={styles.emptyView} data-testid="studio-workspace-error"><CircleAlert size={36} /><h2>发布信息暂未读取完成</h2><p>{work.workspace.error || "请重新读取，账号与作品信息会保留。"}</p><button type="button" className={styles.button} disabled={!!work.busy || work.workspace.loading} onClick={() => void work.refreshAccounts()}><RefreshCw size={15} />重新读取</button></div> : <>
        {view === "overview" && <StudioOverview
          work={work}
          hasDraft={hasDraft}
          editor={overviewEditor && <StudioComposer compact work={work} plugin={plugin} step={1}
            onStep={next => { setStep(next); navigate("compose"); }} onAccounts={() => navigate("accounts")} />}
          onStart={start}
          onContinue={openOverviewEditor}
          onCloseEditor={() => setOverviewEditor(false)}
          onImport={() => { openOverviewEditor(); void work.openImport(); }}
          onOpenDraft={id => { openOverviewEditor(); void work.importItem(id); }}
          onCalendar={() => navigate("calendar")}
          onHistory={() => navigate("history")}
          pluginState={plugin.state}
          onAccounts={() => navigate("accounts")}
          onPlatform={(key, origin) => setOverviewAccount({ key, origin })}
        />}
        {view === "compose" && <StudioComposer work={work} plugin={plugin} step={step} onStep={setStep} onAccounts={() => navigate("accounts")} />}
        {view === "accounts" && <AccountsPanel work={work} plugin={plugin} />}
        {view === "history" && <StudioHistoryPanel work={work} onCompose={() => { setStep(1); navigate("compose"); }} />}
        {view === "calendar" && <StudioCalendar work={work} onCompose={() => { setStep(1); navigate("compose"); }} />}
      </>}
    </main>
    {work.importOpen && <ImportDialog work={work} />}
    {view === "overview" && overviewPlatform && overviewAccount && <StudioDialog title={overviewPlatform.name + "账号"}
      description="查看账号和授权方式。" testId="studio-overview-platform-dialog"
      origin={overviewAccount.origin} onClose={() => setOverviewAccount(null)}
      footer={<button type="button" className={styles.quietButton} onClick={() => { setOverviewAccount(null); navigate("accounts"); }}>查看全部平台账号</button>}>
      <AccountsPanel work={work} plugin={plugin} platform={overviewPlatform} />
    </StudioDialog>}
    <StudioPublishDialogs work={work} />
    {resetOpen && <StudioDialog title="清空当前编辑？" description="已保存的草稿与发布记录会保留，当前未保存内容和本地素材选择会清空。" onClose={() => setResetOpen(false)} footer={<><button type="button" data-studio-focus="true" className={styles.button} onClick={() => setResetOpen(false)}>保留编辑</button><button type="button" className={styles.primaryButton} onClick={() => { work.resetDraft(); setResetOpen(false); setStep(1); navigate("compose"); }}>清空并新建</button></>}><p>开始一份新的发布稿。</p></StudioDialog>}
  </div>;
}
