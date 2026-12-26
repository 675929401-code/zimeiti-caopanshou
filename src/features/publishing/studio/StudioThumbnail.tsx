"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { FileImage, FileText, Film, Loader2, Play } from "lucide-react";
import type { StudioMedia } from "./types";
import styles from "./Studio.module.css";

// Imported files have already been fetched and validated. Display that exact
// file without requesting a second copy or changing the saved source reference.
export function useStudioPreviewUrl(media?: StudioMedia) {
  const file = media?.stage === "local" ? undefined : media?.file;
  const [local, setLocal] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file) { setLocal(undefined); return; }
    const url = URL.createObjectURL(file);
    setLocal({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return file ? local?.file === file ? local.url : undefined : media?.url;
}

interface ThumbnailProps {
  kind: "video" | "image" | "draft";
  thumbnail?: string;
  videoUrl?: string;
}

export function StudioThumbnail({ kind, thumbnail, videoUrl }: ThumbnailProps) {
  const host = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [failedImage, setFailedImage] = useState<string>();
  const [failedVideo, setFailedVideo] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  useEffect(() => {
    if (!host.current || kind === "draft") return;
    if (!window.IntersectionObserver) { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "80px" });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [kind]);

  if (kind === "draft") return <span className={styles.importPreview}><FileText size={28} /></span>;
  const image = thumbnail !== failedImage ? thumbnail : undefined;
  const video = kind === "video" && videoUrl !== failedVideo ? videoUrl : undefined;
  const source = image || video;
  return <span ref={host} className={styles.importPreview}>
    {visible && image && <img src={image} decoding="async" alt=""
      onLoad={() => setLoaded(image)} onError={() => setFailedImage(image)} />}
    {visible && !image && video && <video muted playsInline preload="metadata" aria-hidden="true"
      src={video + "#t=0.1"} onLoadedData={() => setLoaded(video)} onError={() => setFailedVideo(video)} />}
    {source && visible && loaded !== source && <Loader2 size={18} className={styles.spin} aria-hidden="true" />}
    {!source && <span className={styles.tileFallback}>
      {kind === "video" ? <Film size={20} /> : <FileImage size={20} />}<span>缩略图暂不可用</span>
    </span>}
    {kind === "video" && source && <span className={styles.tileVideo}><Play size={12} fill="currentColor" /></span>}
  </span>;
}

export function SelectedThumbnail({ media }: { media: StudioMedia }) {
  const url = useStudioPreviewUrl(media);
  return <StudioThumbnail kind={media.kind} thumbnail={media.kind === "image" ? url : undefined}
    videoUrl={media.kind === "video" ? url : undefined} />;
}
