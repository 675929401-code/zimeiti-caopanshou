"use client";

import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, X, ZoomIn } from "lucide-react";
import { COVER_HISTORY_LIFETIME_MS } from "@/lib/cover-history-retention";
import type { CoverGenerationTask } from "@/lib/cover-generation-attempt";
import styles from "./cover-workbench.module.css";

export type CoverPreview = { src: string; title: string; ratio: string; createdAt?: string };

export function CoverResultCard({ task, onPreview, featured = false }: { task: CoverGenerationTask; featured?: boolean; onPreview: (item: CoverPreview) => void }) {
  const [failed, setFailed] = useState(false);
  const title = task.title || "未命名封面";
  const src = "/api/cover/history/content?" + new URLSearchParams({ assetId: task.assetId! });
  return <button type="button" className={featured ? styles.featuredCover : styles.coverTile} aria-label={`放大预览：${title}（${task.ratio}）`}
    onClick={() => onPreview({ src, title, ratio: task.ratio, createdAt: task.createdAt })}>
    <span className={styles.tileImage}>
      {failed ? <ImageIcon size={22} aria-hidden="true" /> :
        // eslint-disable-next-line @next/next/no-img-element
        <img src={featured ? src : src + "&view=thumbnail"} loading={featured ? "eager" : "lazy"} decoding="async" alt="" onError={() => setFailed(true)} />}
      <ZoomIn className={styles.zoomHint} size={16} aria-hidden="true" />
    </span>
    <span className={styles.tileCaption}><strong>{title}</strong><small>{task.ratio}</small></span>
  </button>;
}

export function CoverZoomPreview({ item, onClose }: { item: CoverPreview; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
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
      <button type="button" autoFocus aria-label="关闭大图预览" onClick={onClose}><X size={20} /></button>
    </div>
    <div className={styles.zoomStage} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      {failed ? <p role="alert">原图暂时无法读取</p> :
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.src} alt={item.title} onError={() => setFailed(true)} />}
    </div>
  </dialog>;
}
