"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { History, MessagesSquare, ChevronRight } from "lucide-react";
import type { Square } from "./square-navigation";
import { createPortal } from "react-dom";

// A long reply keeps a hidden creation menu mounted for each set of prompts.
// Only a visible menu or dialog should take precedence over history.
function hasOpenOverlay(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).some(element =>
    !element.hidden && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
}

// Preview state lives here. Pointer movement never dispatches into the catalog or chat store.
export function HistoryDock({ square, children }: {
  square?: Square; children: () => ReactNode;
}) {
  const auto = !!square?.historyAuto;
  // Leave the closed gallery free of history rows, then retain the search and scroll DOM
  // through subsequent previews. The account key resets this lifetime on user change.
  const [prepared, setPrepared] = useState(!auto);
  const [preview, setPreview] = useState(false);
  const ready = !auto || preview || prepared;
  const content = useMemo(() => ready ? children() : null, [ready, children]);
  const over = useRef(false);
  const keyboardFocus = useRef(false);
  const edge = useRef<HTMLButtonElement>(null);
  const doc = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  const close = useCallback(() => { clearTimeout(timer.current); setPreview(false); }, []);
  const show = () => { cancel(); setPrepared(true); setPreview(true); };
  function deferClose() {
    cancel();
    if (!auto) return;
    timer.current = setTimeout(() => {
      if (keyboardFocus.current && doc.current?.contains(document.activeElement)) return;
      setPreview(false);
    }, 260);
  }
  useLayoutEffect(() => {
    over.current = false;
    if (!auto) setPrepared(true);
    close();
    return () => clearTimeout(timer.current);
  }, [square?.chat, auto, close]);
  useEffect(() => {
    if (!auto || !preview) return;
    const outside = (event: PointerEvent) => {
      if (!doc.current?.contains(event.target as Node) && !edge.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || hasOpenOverlay('[role="dialog"],[role="alertdialog"],[role="menu"]')) return;
      close();
      edge.current?.focus({ preventScroll:true });
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [auto, preview, close]);
  const open = !auto || preview;
  const [tip, setTip] = useState<{ text: string; left: number; top: number } | null>(null);
  useEffect(() => {
    const dock = doc.current;
    if (!open || !dock) return;
    let delay = 0;
    const hide = () => { clearTimeout(delay); setTip(null); };
    function inspect(e: Event) {
      hide();
      const button = e.target instanceof HTMLElement && e.target.closest(".sidebar-conv-item > button[data-preview]");
      if (!button || (e.type === "focusin" && !button.matches(":focus-visible"))) return;
      delay = window.setTimeout(() => {
        const summary = button.parentElement?.querySelector<HTMLElement>(".sq-subject");
        const text = button.getAttribute("data-preview");
        if (!text || !summary || !button.isConnected || summary.scrollWidth <= summary.clientWidth) return;
        const rect = button.getBoundingClientRect();
        setTip({ text, left: Math.min(rect.right + 18, innerWidth - 326), top: Math.max(8, Math.min(rect.top, innerHeight - 160)) });
      }, 420);
    }
    const events = new AbortController();
    const options = { signal: events.signal, capture: true };
    dock.addEventListener("mouseover", inspect, options);
    dock.addEventListener("focusin", inspect, options);
    for (const event of ["mouseout", "focusout", "scroll", "pointerdown", "keydown"]) dock.addEventListener(event, hide, options);
    window.addEventListener("resize", hide, options);
    return () => { events.abort(); hide(); };
  }, [open, square?.chat]);
  if (!square) return <>{content}</>;
  return <>
    {open && tip && createPortal(<div aria-hidden="true" className="sq-history-tip"
      style={{ left: tip.left, top: tip.top }}>{tip.text}</div>, document.body)}
    {auto && <button ref={edge} type="button" className="sq-edge" aria-label="展开对话历史"
      aria-expanded={open} aria-controls="square-history"
      onPointerEnter={e => {
        if (e.pointerType !== "mouse" || e.buttons || hasOpenOverlay(".sq-fly,[role='menu'],[role='dialog'],[role='alertdialog']")) return;
        cancel();
        if (!preview) {
          setPrepared(true);
          timer.current = setTimeout(show, 110);
        }
      }}
      onPointerDown={cancel}
      onPointerLeave={e => { if (e.pointerType === "mouse") deferClose(); }}
      onClick={event => {
        const keyboard = event.detail === 0;
        keyboardFocus.current = keyboard;
        show();
        if (keyboard) requestAnimationFrame(() => doc.current?.querySelector("input")?.focus({ preventScroll:true }));
      }}>
      <svg className="sq-edge-shape" viewBox="0 0 36 192" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0 C0 20 35 12 35 40 V152 C35 180 0 172 0 192" vectorEffect="non-scaling-stroke"/>
      </svg>
      <span aria-hidden="true"><History size={16}/><span>对话历史</span><ChevronRight size={14}/></span>
    </button>}
    <div id="square-history" ref={doc} className="sq-history-dock" data-open={open || undefined} inert={!open}
      onKeyDownCapture={() => { keyboardFocus.current = true; }}
      onPointerDownCapture={() => { keyboardFocus.current = false; }}
      onClickCapture={e => {
        if (auto && (e.target as Element).closest(".new-chat-btn,.sidebar-conv-item [aria-label^='打开对话']")) close();
      }}
      onPointerEnter={() => { if (auto) { cancel(); over.current = true; } }}
      onPointerLeave={e => { if (auto) { over.current = false; if (e.pointerType === "mouse") deferClose(); } }}
      onBlur={e => { if (auto && !over.current && !e.currentTarget.contains(e.relatedTarget)) deferClose(); }}>
      <div className="sq-history-heading">
        <strong><span className="sq-history-mark" aria-hidden="true"><MessagesSquare size={19}/></span>对话历史</strong>
      </div>
      {content}
    </div>
  </>;
}
