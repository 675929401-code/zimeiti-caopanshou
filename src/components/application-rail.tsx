"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { ChevronDown, ChevronRight, Clapperboard, Ellipsis, Film, Image as ImageIcon, LayoutGrid,
  Mic, Send, ShoppingBag, Sparkles, Wrench, type LucideIcon } from "lucide-react";
import { useWorkspaceIntent } from "./workspace-route";
import { compactNames, type AppLink } from "./application-links";

interface Rail {
  items: AppLink[];
  expanded: boolean;
  go: (item: AppLink) => void;
  failed: boolean;
  reload: () => void;
}

export const icons: Record<string, LucideIcon> = {
  marketplace: LayoutGrid, storyboard_workbench: Clapperboard, create: Film, voice: Mic, cover: ImageIcon,
  youcai: Sparkles, commerce_agent: ShoppingBag, publish_center: Send, toolbox: Wrench, more: Ellipsis,
};

export function LinkGroup({ item, square, current }: { item: AppLink; square: Pick<Rail, "go">; current?: string }) {
  const intent = useWorkspaceIntent();
  const [all, setAll] = useState(false);
  const children = item.children || [];
  return <div className="sq-sub">
    {children.slice(0, all ? undefined : 4).map(child =>
      <button key={child.key} {...intent(child)} aria-current={child.route === current ? "page" : undefined} title={child.label} onClick={() => square.go(child)}>{child.label}</button>)}
    {children.length > 4 && <button className="sq-all" onClick={() => setAll(v => !v)}>{all ? "收起" : "查看全部"}</button>}
  </div>;
}

export function ApplicationRail({ square, activeKey, current }: {
  square: Rail; activeKey?: string; current?: string;
}) {
  const intent = useWorkspaceIntent();
  const [pending, navigate] = useTransition();
  const [target, setTarget] = useState<string>();
  const { expanded } = square;
  const [groups, setGroups] = useState<string[]>(["commerce_agent", "toolbox"]);
  const [flyout, setFlyout] = useState<{ key: string; y: number }>();
  const ref = useRef<HTMLElement>(null);
  // A new page can mount under a stationary mouse. Pointer-enter alone
  // must not reopen a menu over the editor the user has just requested.
  const hoverKey = useRef<string | undefined>(undefined);
  const revealSubmenu = useRef(false);
  useLayoutEffect(() => {
    if (!revealSubmenu.current) return;
    revealSubmenu.current = false;
    ref.current?.querySelector<HTMLButtonElement>('.sq-app:has([aria-expanded="true"][data-nav-key]:focus) .sq-sub button')?.focus({ preventScroll: true });
  });
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function select(group: AppLink, item = group) {
    cancel();
    setFlyout(undefined);
    hoverKey.current = group.key;
    setTarget(group.key);
    navigate(() => square.go(item));
  }
  function cancel() { clearTimeout(closeTimer.current); }
  function leave() { hoverKey.current = undefined; cancel(); closeTimer.current = setTimeout(() => setFlyout(undefined), 160); }
  useEffect(() => {
    const closeFlyout = () => { hoverKey.current = undefined; setFlyout(undefined); };
    window.addEventListener("resize", closeFlyout);
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setFlyout(undefined); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => { cancel(); window.removeEventListener("resize", closeFlyout); document.removeEventListener("pointerdown", close); document.removeEventListener("focusin", close); };
  }, []);
  useLayoutEffect(() => {
    cancel();
    setFlyout(undefined);
    const scroller = ref.current?.querySelector<HTMLElement>(".sq-app-scroll");
    const row = scroller?.querySelector<HTMLElement>(".sq-app-row[data-selected]");
    if (!scroller || !row) return;
    if (row.parentElement === scroller.firstElementChild) {
      scroller.scrollTop = 0;
      return;
    }
    const bounds = scroller.getBoundingClientRect(), active = row.getBoundingClientRect();
    if (active.top < bounds.top) scroller.scrollTop += active.top - bounds.top;
    else if (active.bottom > bounds.bottom) scroller.scrollTop += active.bottom - bounds.bottom;
  }, [activeKey, current, expanded, square.items.length]);
  const more = square.items.filter(item => item.key.startsWith("shortcut-"));
  const active = square.items.find(item => item.route === current)?.key ?? activeKey;
  const highlight = pending && target ? target : active;
  const lastRow = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const next = ref.current?.querySelector<HTMLElement>(".sq-app-row[data-highlight]");
    const old = lastRow.current;
    lastRow.current = next ?? null;
    if (!next || !old?.isConnected || next === old || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Never sweep the highlight across unrelated menu items on a long jump.
    const row = next.getBoundingClientRect();
    const dy = old.getBoundingClientRect().top - row.top;
    if (!row.height || !dy) return;
    const nearby = Math.abs(dy) < row.height * 1.6;
    const travel = nearby ? dy : Math.sign(dy) * 9;
    next.querySelector(".sq-highlight")?.animate([
      { translate: "0 " + travel + "px", opacity: nearby ? 1 : .48 },
      { translate: "none", opacity: 1 },
    ], { duration: nearby ? 165 : 140, easing: "cubic-bezier(.22,.75,.25,1)" });
  }, [highlight, expanded, square.items.length]);
  const visible = expanded ? square.items : square.items.filter(item => !item.key.startsWith("shortcut-"));
  if (!expanded && more.length) visible.push({ key: "more", label: "更多", route: "", children: more });
  return <nav ref={ref} className="sq-apps" data-rail-mode={expanded ? "full" : "compact"} aria-label="应用导航" onKeyDown={e => {
    if ((e.key === "Escape" || e.key === "ArrowLeft") && flyout) {
      e.preventDefault();
      setFlyout(undefined);
      ref.current?.querySelector<HTMLButtonElement>('.sq-app-row [aria-expanded="true"]')?.focus();
    }
  }}>
    {expanded && <h2 className="sq-rail-heading">工作台</h2>}
    <div className="sq-app-scroll" onScroll={() => setFlyout(undefined)}>
    {visible.map(item => {
      const Icon = icons[item.key] || LayoutGrid;
      const group = !!item.children?.length;
      const selected = item.key === active || (item.key === "more" && more.some(i => i.key === active));
      const lit = item.key === highlight || (item.key === "more" && more.some(i => i.key === highlight));
      const open = expanded ? groups.includes(item.key) : flyout?.key === item.key;
      function show(el: HTMLElement) {
        cancel();
        if (!expanded) setFlyout(group ? { key: item.key, y: Math.max(72, Math.min(el.getBoundingClientRect().top, window.innerHeight - 194)) } : undefined);
      }
      function toggle(el: HTMLElement) {
        if (expanded) setGroups(before => open ? before.filter(key => key !== item.key) : [...before, item.key]);
        else show(el);
      }
      return <div key={item.key} className="sq-app" onPointerMove={e => {
        if (e.pointerType !== "mouse" || expanded || hoverKey.current === item.key) return;
        hoverKey.current = item.key;
        show(e.currentTarget);
      }} onMouseLeave={leave}>
        <div className="sq-app-row" data-selected={selected || undefined} data-highlight={lit || undefined}>
          <button type="button" title={item.label} aria-label={item.label} data-nav-key={item.key} {...intent(item)} aria-busy={(pending && target === item.key) || undefined}
            aria-current={selected ? "page" : undefined} aria-expanded={group ? open : undefined}
            onKeyDown={e => { if (group && e.key === "ArrowRight") {
              e.preventDefault();
              if (open) e.currentTarget.closest(".sq-app")?.querySelector<HTMLButtonElement>(".sq-sub button")?.focus();
              else { revealSubmenu.current = true; toggle(e.currentTarget); }
            } }}
            onClick={e => {
              if (item.key === "more") toggle(e.currentTarget);
              else select(item);
            }}>
            <Icon size={19} strokeWidth={1.85}/><span>{expanded ? item.label : compactNames[item.key] || Array.from(item.label).slice(0, 4).join("")}</span>
            {!expanded && group && <ChevronRight className="sq-mini-arrow" size={12}/>}
          </button>
          {expanded && group && <button aria-label={(open ? "收起" : "展开") + item.label} aria-expanded={open}
            onClick={e => toggle(e.currentTarget)}><ChevronDown size={15}/></button>}
          {lit && <span className="sq-highlight" aria-hidden="true"/>}
        </div>
        {group && (expanded || open) && <div className={expanded ? "sq-group" : "sq-fly"} inert={!open} style={expanded ? undefined : { top: flyout?.y, "--fly-top": flyout?.y + "px" } as React.CSSProperties}
          onMouseEnter={cancel} onMouseLeave={leave} onFocus={cancel}>
          {!expanded && <strong>{item.label}</strong>}
          <div className="sq-sub-wrap"><LinkGroup item={item} current={current} square={{ go: child => select(item, child) }}/></div>
        </div>}
      </div>;
    })}
    {square.failed && <button className="sq-retry" onClick={square.reload}>重试导航</button>}
    </div>
  </nav>;
}
