"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eye } from "lucide-react";
import { readImageDownloadBlob } from "@/lib/generated-image-download";
import { frameCaptions, renderFramePrint } from "@/lib/storyboard-frame-layout";
import type { PreviewMedia } from "./storyboard-media-preview";

export function StoryboardFrameImage({ original, order, sourcePrompt, recordId, token, onPreview }: {
  original: string; order: number; sourcePrompt?: string; recordId?: string; token: string; onPreview: (media: PreviewMedia) => void;
}) {
  const source = useRef<HTMLImageElement>(null);
  const captions = useMemo(() => frameCaptions(sourcePrompt), [sourcePrompt]);
  const [print, setPrint] = useState<{ original: string; prompt?: string; url: string } | null>(null);
  useEffect(() => {
    const image = source.current;
    if (!image || !captions) return;
    let stopped = false, url = "";
    const controller = new AbortController();
    // A signed storage preview is displayable but cannot be sampled by a
    // canvas. Read that exact archived order through the owner's media route.
    // Never attach an authorization header to the external image URL.
    async function build(preview: HTMLImageElement, lines: string[]) {
      const remote = new URL(preview.src, location.href).origin !== location.origin;
      if (remote && recordId && token) {
        const sourceBlob = await readImageDownloadBlob({ kind: "provider_url", recordId }, token, controller.signal);
        if (stopped) return null;
        const bitmap = await createImageBitmap(sourceBlob);
        try { return stopped ? null : await renderFramePrint(bitmap, lines); }
        finally { bitmap.close(); }
      }
      await preview.decode();
      return stopped ? null : renderFramePrint(preview, lines);
    }
    const observer = new IntersectionObserver(entries => {
      if (stopped || !entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void build(image, captions).then(blob => {
        if (!blob || stopped) return;
        url = URL.createObjectURL(blob);
        setPrint({ original, prompt: sourcePrompt, url });
      }).catch(() => undefined);
    });
    observer.observe(image);
    return () => {
      stopped = true;
      controller.abort();
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [captions, original, sourcePrompt, recordId, token]);
  const printUrl = print?.original === original && print.prompt === sourcePrompt ? print.url : undefined;
  return <button type="button" title={printUrl ? "统一排版 · 可切换原图" : "查看原图"} aria-label={`放大分段 ${order} 分镜图`}
    onClick={() => onPreview({ url: original, type: "image", printUrl, order, hasCaptions: !!captions })}>
    <img ref={source} src={printUrl || original} alt={`任务${order}故事板`} />
    <span><Eye />{printUrl ? "查看排版与原图" : "查看原图"}</span>
  </button>;
}
