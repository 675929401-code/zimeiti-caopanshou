"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

type Props = {
  title: string;
  subtitle?: string;
  testId: string;
  dirty: boolean;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  message?: string;
  error?: boolean;
  step: string;
};

export function AdminPermissionDialog({ title, subtitle, testId, dirty, busy, onClose, children, footer, message, error, step }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const titleId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    bodyRef.current?.scrollTo(0, 0);
    titleRef.current?.focus({ preventScroll: true });
  }, [step, confirmDiscard]);
  function requestClose() {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }
  return <dialog ref={dialogRef} className="admin-permission-dialog" aria-labelledby={titleId} data-testid={testId}
    onCancel={event => { event.preventDefault(); if (confirmDiscard) setConfirmDiscard(false); else requestClose(); }}>
    <header className="admin-permission-header">
      <div><h2 ref={titleRef} tabIndex={-1} id={titleId}>{confirmDiscard ? "放弃未保存的修改？" : title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      <button type="button" onClick={requestClose} disabled={busy} aria-label="关闭窗口" className="admin-permission-close"><X size={18} /></button>
    </header>
    <div className="admin-permission-body" ref={bodyRef}>
      {confirmDiscard ? <p>关闭后，本次填写和勾选的内容将被清除。</p> : children}
    </div>
    {message && !confirmDiscard && <p role={error ? "alert" : "status"} className="admin-permission-message">{message}</p>}
    <footer className="admin-permission-footer">{confirmDiscard ? <>
      <button type="button" onClick={() => setConfirmDiscard(false)}>继续编辑</button>
      <button type="button" onClick={onClose}>放弃修改</button>
    </> : footer}</footer>
  </dialog>;
}
