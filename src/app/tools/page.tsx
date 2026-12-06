"use client";

import dynamic from "next/dynamic";
import { ArrowDown } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import ExtractPage from "@/app/extract/page";
import { ToolboxOpening } from "./toolbox-opening";
import { TOOL_TABS } from "./toolbox-tabs";
import { ToolboxArtwork } from "./toolbox-artwork";
import { useRouter, useSearchParams } from "next/navigation";
import { ToolboxProvider, type ToolboxTabId } from "@/components/toolbox-context";
import { ToolsPageHeader } from "./tools-page-header";
import styles from "./tools.module.css";
import navigation from "./tools-navigation.module.css";

const FormatterPage = dynamic(() => import("@/app/formatter/page"), {
  loading: () => <div className={styles.loading}>正在加载排版工具...</div>,
});
const SegmenterPage = dynamic(() => import("@/app/segmenter/page"), {
  loading: () => <div className={styles.loading}>正在加载分段工具...</div>,
});


type ToolTab = ToolboxTabId;
type ToolPanel = "extract" | "format" | "segment";
const DEFAULT_TOOL_TAB: ToolTab = "text";
const TOOLBOX_ACTIVE_TAB_KEY = "toolbox_active_tab";
const TOOLBOX_ACTIVE_TAB_READY_KEY = "toolbox_active_tab_ready";

function panelForTab(tab: ToolTab): ToolPanel {
  if (tab === "text" || tab === "video") return "extract";
  return tab;
}

function normalizeTab(value: string | null): ToolTab {
  return TOOL_TABS.some((tab) => tab.id === value) ? value as ToolTab : DEFAULT_TOOL_TAB;
}

function readStoredToolTab(): ToolTab {
  if (typeof window === "undefined") return DEFAULT_TOOL_TAB;
  try {
    if (window.localStorage.getItem(TOOLBOX_ACTIVE_TAB_READY_KEY) !== "1") return DEFAULT_TOOL_TAB;
    return normalizeTab(window.localStorage.getItem(TOOLBOX_ACTIVE_TAB_KEY));
  } catch {
    return DEFAULT_TOOL_TAB;
  }
}

function persistToolTab(tab: ToolTab) {
  try {
    window.localStorage.setItem(TOOLBOX_ACTIVE_TAB_KEY, tab);
    window.localStorage.setItem(TOOLBOX_ACTIVE_TAB_READY_KEY, "1");
  } catch {
    // A blocked storage backend must not prevent navigation or tool use.
  }
}

function toolHref(tab: ToolTab) {
  const url = new URL(window.location.href);
  url.searchParams.set("tab", tab);
  return `${url.pathname}${url.search}${url.hash}`;
}

function ToolboxWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<ToolTab>(() => requestedTab ? normalizeTab(requestedTab) : readStoredToolTab());
  const [mountedPanels, setMountedPanels] = useState<Set<ToolPanel>>(
    () => new Set([panelForTab(normalizeTab(requestedTab))]),
  );
  const [compactDock, setCompactDock] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const previousTab = useRef(activeTab);
  const entryMotion = useRef<Animation | null>(null);

  useEffect(() => {
    const normalized = requestedTab ? normalizeTab(requestedTab) : readStoredToolTab();
    setActiveTab((current) => current === normalized ? current : normalized);
    if (requestedTab !== normalized) {
      window.history.replaceState(window.history.state, "", toolHref(normalized));
    }
  }, [requestedTab]);

  useEffect(() => {
    const panel = panelForTab(activeTab);
    setMountedPanels((current) => current.has(panel) ? current : new Set([...current, panel]));
  }, [activeTab]);

  useEffect(() => {
    const restoreTabFromHistory = () => {
      const params = new URLSearchParams(window.location.search);
      setActiveTab(normalizeTab(params.get("tab")));
    };
    window.addEventListener("popstate", restoreTabFromHistory);
    return () => window.removeEventListener("popstate", restoreTabFromHistory);
  }, []);

  useEffect(() => {
    const compact = window.matchMedia("(max-width: 760px)");
    const syncDockOrientation = () => setCompactDock(compact.matches);
    syncDockOrientation();
    compact.addEventListener("change", syncDockOrientation);
    return () => compact.removeEventListener("change", syncDockOrientation);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']")) return;
      router.push("/");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  const selectTab = useCallback((tab: ToolTab) => {
    persistToolTab(tab);
    if (tab === activeTab) return;
    setActiveTab(tab);
    window.history.pushState(window.history.state, "", toolHref(tab));
  }, [activeTab]);

  const moveTabFocus = (current: ToolTab, direction: -1 | 1) => {
    const currentIndex = TOOL_TABS.findIndex((tab) => tab.id === current);
    const nextIndex = (currentIndex + direction + TOOL_TABS.length) % TOOL_TABS.length;
    const nextTab = TOOL_TABS[nextIndex].id;
    selectTab(nextTab);
    requestAnimationFrame(() => document.getElementById(`tool-tab-${nextTab}`)?.focus());
  };

  const activeTool = TOOL_TABS.find((tab) => tab.id === activeTab) || TOOL_TABS[0];
  const activePanel = panelForTab(activeTab);
  const activeIndex = TOOL_TABS.indexOf(activeTool);

  const focusWorkspace = () => {
    const surface = workspace.current;
    const panel = surface?.querySelector("[role='tabpanel']:not([hidden])");
    if (!surface || !panel) return;

    const focusVisibleInput = () => {
      const inputs = panel.querySelectorAll<HTMLTextAreaElement>("textarea:not([disabled]):not([readonly])");
      const entry = Array.from(inputs).find(input => input.getClientRects().length > 0) ?? surface;
      entry.focus({ preventScroll: true });
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      entry.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth", block: "nearest" });
    };

    const returnToEditor = panel.querySelector<HTMLButtonElement>(".toolbox-embedded-toolbar .toolbox-toolbar-action[aria-pressed='true']");
    if (returnToEditor) {
      returnToEditor.click();
      requestAnimationFrame(focusVisibleInput);
    } else {
      focusVisibleInput();
    }
  };

  useEffect(() => {
    const from = TOOL_TABS.findIndex(tab => tab.id === previousTab.current);
    previousTab.current = activeTab;
    const element = workspace.current;
    if (!element || from === activeIndex || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const currentTransform = entryMotion.current?.playState === "running" ? getComputedStyle(element).transform : null;
    entryMotion.current?.cancel();
    const offset = activeIndex > from ? 12 : -12;
    const direction = compactDock ? "translateX" : "translateY";
    entryMotion.current = element.animate(
      [{ transform: currentTransform ?? `${direction}(${offset}px)`, opacity: .84 }, { transform: "none", opacity: 1 }],
      { duration: 235, easing: "cubic-bezier(.2,.76,.25,1)" },
    );
  }, [activeIndex, activeTab, compactDock]);

  useEffect(() => () => entryMotion.current?.cancel(), []);

  return (
    <div className={styles.page} data-page="tools" data-tool-tab={activeTab}>
      <ToolsPageHeader title="效率工具" />
      <main className={styles.main}>
        <section className={styles.workbenchFrame} aria-label="效率工具工作区">
          <div className={navigation.dock}>
            <div className={navigation.feature}>
              <ToolboxArtwork activeTab={activeTab} />
              {TOOL_TABS.map(({ id, title, caption, action }) => (
                <div key={id} className={navigation.featureCopy} hidden={activeTab !== id}>
                  <h2>{title}</h2>
                  <p>{caption}</p>
                  <button type="button" className={navigation.featureAction} onClick={focusWorkspace}>
                    {action}<ArrowDown size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
            <nav className={styles.toolRail} aria-label="工具功能">
              <div className={navigation.tabs} role="tablist" aria-label="工具箱功能" aria-orientation={compactDock ? "horizontal" : "vertical"}
                style={{ "--tool-tab-slot": activeIndex } as CSSProperties}>
                <span className={navigation.indicator} data-tool-indicator="" aria-hidden="true" />
                {TOOL_TABS.map(({ id, label, detail, Icon }) => (
                  <button
                    key={id}
                    id={`tool-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-label={label}
                    data-tool-choice={id}
                    aria-selected={activeTab === id}
                    aria-controls={`tool-panel-${panelForTab(id)}`}
                    tabIndex={activeTab === id ? 0 : -1}
                    onClick={() => selectTab(id)}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                        event.preventDefault();
                        moveTabFocus(id, 1);
                      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                        event.preventDefault();
                        moveTabFocus(id, -1);
                      } else if (event.key === "Home" || event.key === "End") {
                        event.preventDefault();
                        const targetTab = event.key === "Home" ? TOOL_TABS[0].id : TOOL_TABS[TOOL_TABS.length - 1].id;
                        selectTab(targetTab);
                        requestAnimationFrame(() => document.getElementById(`tool-tab-${targetTab}`)?.focus());
                      }
                    }}
                  >
                    <span className={navigation.icon}><Icon aria-hidden="true" /></span>
                    <span className={navigation.caption}><strong>{label}</strong><small>{detail}</small></span>
                  </button>
                ))}
              </div>
            </nav>
          </div>

          <section className={styles.stage} aria-label={activeTool.label}>
            <div className={styles.workspace} ref={workspace} tabIndex={-1}>
              <ToolboxProvider activeTab={activeTab} onTabChange={selectTab}>
                {(activePanel === "extract" || mountedPanels.has("extract")) && (
                  <div
                    id="tool-panel-extract"
                    role="tabpanel"
                    aria-labelledby={`tool-tab-${activeTab === "video" ? "video" : "text"}`}
                    className={styles.toolPanel}
                    hidden={activePanel !== "extract"}
                  >
                    <ExtractPage />
                  </div>
                )}
                {(activePanel === "format" || mountedPanels.has("format")) && (
                  <div id="tool-panel-format" role="tabpanel" aria-labelledby="tool-tab-format" className={styles.toolPanel} hidden={activePanel !== "format"}>
                    <FormatterPage />
                  </div>
                )}
                {(activePanel === "segment" || mountedPanels.has("segment")) && (
                  <div id="tool-panel-segment" role="tabpanel" aria-labelledby="tool-tab-segment" className={`${styles.toolPanel} ${navigation.segmentPanel}`} hidden={activePanel !== "segment"}>
                    <SegmenterPage />
                  </div>
                )}
              </ToolboxProvider>
            </div>
          </section>
        </section>
      </main>
    </div>
  );
}

export default function ToolboxPage() {
  return (
    <Suspense fallback={<ToolboxOpening />}>
      <ToolboxWorkspace />
    </Suspense>
  );
}
