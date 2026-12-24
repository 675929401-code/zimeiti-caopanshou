"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { History, PanelLeftClose, PanelLeftOpen, MessagesSquare, ChevronRight } from "lucide-react";
import type { Square } from "./square-navigation";

// Preview state lives here. Pointer movement never dispatches into the catalog or chat store.
export function HistoryDock({ square, children }: {
  square?: Square; children: ReactNode;
}) {
  const auto = !!square?.historyAuto;
  const [preview, setPreview] = useState(false);
  const over = useRef(false);
  const edge = useRef<HTMLButtonElement>(null);
  const doc = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  const close = useCallback(() => { clearTimeout(timer.current); setPreview(false); }, []);
  const show = () => { cancel(); setPreview(true); };
  function deferClose() {
    cancel();
    if (!auto) return;
    timer.current = setTimeout(() => {
      const field = doc.current?.querySelector("input");
      if (field && field === document.activeElement) return;
      if (doc.current?.querySelector(":focus-visible")) return;
      setPreview(false);
    }, 260);
  }
  useLayoutEffect(() => {
    over.current = false;
    close();
    return () => clearTimeout(timer.current);
  }, [square?.chat, auto, close]);
  useEffect(() => {
    if (!auto || !preview) return;
    const outside = (event: PointerEvent) => {
      if (!doc.current?.contains(event.target as Node) && !edge.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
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
  if (!square) return <>{children}</>;
  const open = !auto || preview;
  return <>
    {auto && <button ref={edge} type="button" className="sq-edge" aria-label="展开对话历史"
      aria-expanded={open} aria-controls="square-history" title="悬停预览，点击固定对话历史"
      onPointerEnter={e => {
        if (e.pointerType !== "mouse" || e.buttons || document.querySelector(".sq-fly,[role='menu'],[role='dialog']")) return;
        cancel();
        if (!preview) timer.current = setTimeout(show, 110);
      }}
      onPointerDown={cancel}
      onPointerLeave={deferClose}
      onClick={event => {
        const keyboard = event.detail === 0;
        close(); square.setHistoryPinned(true);
        if (keyboard) requestAnimationFrame(() => doc.current?.querySelector("input")?.focus({ preventScroll:true }));
      }}>
      <span><History size={16}/><span>历史</span><ChevronRight size={13}/></span>
    </button>}
    <div id="square-history" ref={doc} className="sq-history-dock" data-open={open || undefined} inert={!open}
      onClickCapture={e => {
        if (auto && (e.target as Element).closest(".new-chat-btn,.sidebar-conv-item [aria-label^='打开对话']")) close();
      }}
      onPointerEnter={() => { if (auto) { cancel(); over.current = true; } }}
      onPointerLeave={() => { if (auto) { over.current = false; deferClose(); } }}
      onBlur={e => { if (auto && !over.current && !e.currentTarget.contains(e.relatedTarget)) deferClose(); }}>
      <div className="sq-history-heading">
        <strong><span className="sq-history-mark" aria-hidden="true"><MessagesSquare size={19}/></span>对话历史</strong>
        <button type="button" title={auto ? "展开并固定对话历史" : "收起对话历史"} aria-label={auto ? "固定对话历史" : "收起对话历史"}
          onClick={event => {
            const keyboard = event.detail === 0;
            close();
            square.setHistoryPinned(auto);
            if (keyboard) requestAnimationFrame(() => (auto ? doc.current?.querySelector("button") : edge.current)?.focus({ preventScroll: true }));
          }}>
          {auto ? <PanelLeftOpen size={16}/> : <PanelLeftClose size={16}/>}
        </button>
      </div>
      {children}
    </div>
  </>;
}
