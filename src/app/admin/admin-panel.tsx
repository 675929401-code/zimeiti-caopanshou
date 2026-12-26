"use client";

import { Component, createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { isChunkLoadError } from "@/lib/chunk-load-error";
import { panelLayouts, type AdminTab } from "./admin-panel-layout";
import styles from "./admin-layout.module.css";

const PanelName = createContext("栏目");

export function AdminPanelLoading() {
  const title = useContext(PanelName);
  return (
    <div role="status" className={styles.panelPending} data-admin-loading="">
      <span>正在加载{title}…</span>
      <div aria-hidden="true"><i /><i /><i /></div>
    </div>
  );
}

// Leave navigation, permission checks and sensitive-action dialogs mounted on panel failure.
class PanelBoundary extends Component<{ children: ReactNode; title: string; route: string }> {
  state = { failed: false, needsReload: false, route: this.props.route };

  static getDerivedStateFromProps(props: { route: string }, state: { route: string }) {
    return props.route === state.route ? null : { failed: false, needsReload: false, route: props.route };
  }

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, needsReload: isChunkLoadError(error) };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { needsReload } = this.state;
    return (
      <div className={styles.panelError} role="alert">
        <strong>{this.props.title}暂时无法显示</strong>
        <p>{needsReload
          ? "页面资源加载中断。请先保存其他未提交的内容，再刷新页面恢复当前栏目。"
          : "可以重新打开这个栏目，或从菜单进入其他栏目。未保存的编辑可能丢失。"}</p>
        <button type="button" onClick={() => {
          // A rejected lazy import stays cached until the document reloads.
          if (needsReload) window.location.reload();
          else this.setState({ failed: false });
        }}>{needsReload ? "刷新页面恢复" : "重新打开"}</button>
      </div>
    );
  }
}

export function AdminPanel({ tab, project, title, children }: {
  tab: AdminTab; project?: string; title: string; children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const route = project ? tab + "/" + project : tab;
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches || !el.animate) return;
    // Opacity only. A transformed ancestor would displace fixed dialogs.
    const entry = el.animate([{ opacity: .87 }, { opacity: 1 }], {
      duration: 145, easing: "cubic-bezier(.2,.75,.25,1)",
    });
    return () => entry.cancel();
  }, [route]);

  return (
    <section ref={root} aria-label={title} data-admin-layout={panelLayouts[tab]} className={styles.panel}>
      <PanelName.Provider value={title}>
        <PanelBoundary title={title} route={route}>{children}</PanelBoundary>
      </PanelName.Provider>
    </section>
  );
}