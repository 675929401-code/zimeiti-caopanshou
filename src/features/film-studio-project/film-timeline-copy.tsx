"use client";

import { useRef, useState } from "react";
import { Download, FileInput, X } from "lucide-react";
import { z } from "zod";
import { ProductionTimelineSchema, type ProductionTimelineClip } from "@/lib/short-drama/production-contracts";
import styles from "./film-studio-production-panel.module.css";

const CopySchema = z.object({
  format: z.literal("film-studio-timeline.v1"),
  projectId: z.string().min(1).max(128),
  revision: z.number().int().positive().safe(),
  clips: ProductionTimelineSchema,
}).strict();
type TimelineCopy = z.infer<typeof CopySchema>;
// 240 clips at 12,000 UTF-16 units each, including JSON escapes.
const MAX_COPY_BYTES = 18 * 1024 * 1024;

export function FilmTimelineCopyPanel({ projectId, revision, clips, disabled, canExport, onRestore, onClose }: {
  projectId: string;
  revision: number;
  clips: ProductionTimelineClip[];
  disabled: boolean;
  canExport: boolean;
  onRestore: (clips: ProductionTimelineClip[]) => string | undefined;
  onClose: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [candidate, setCandidate] = useState<TimelineCopy | null>(null);
  const [error, setError] = useState("");

  function download() {
    setError("");
    // Explicit allowlist: never include account info, playable URLs, local media or full project data.
    const copy = CopySchema.safeParse({
      format: "film-studio-timeline.v1", projectId, revision,
      clips: clips.map(({ id, assetId, shotId, enabled, startSeconds, endSeconds, captionText }) => (
        { id, assetId, shotId, enabled, startSeconds, endSeconds, captionText }
      )),
    });
    if (!copy.success) { setError("片段格式有误，请先检查时间线再下载副本。"); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(copy.data)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.download = "剪辑副本-" + projectId.slice(0, 8) + "-V" + revision + "-" + Date.now() + ".json";
    anchor.href = url;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function read(file: File) {
    setReading(true);
    setCandidate(null);
    setError("");
    try {
      if (!/\.json$/i.test(file.name) || file.size > MAX_COPY_BYTES || !file.size) {
        setError("请选择本页导出的 JSON 剪辑副本，文件需小于 18 MB。");
        return;
      }
      const result = CopySchema.safeParse(JSON.parse(await file.text()));
      if (!result.success) { setError("副本格式不正确，当前时间线未改变。"); return; }
      if (result.data.projectId !== projectId) {
        setError("这是其他项目的剪辑副本，请回到原项目恢复。");
        return;
      }
      setCandidate(result.data);
    } catch {
      setError("无法读取剪辑副本，请检查文件是否完整。");
    } finally {
      setReading(false);
    }
  }

  function restore() {
    if (!candidate || disabled) return;
    const problem = onRestore(candidate.clips);
    if (problem) setError(problem);
  }

  return (
    <section className={styles.copyPanel} aria-label="本机剪辑副本">
      <div>
        <strong>剪辑副本</strong>
        <p>保留项目编号、片段顺序、启用状态、裁剪和自定义字幕。只在本机读写，不含视频。跟随旁白的片段使用项目当前旁白。</p>
      </div>
      <div className={styles.timelineToolbar}>
        <button type="button" onClick={download} disabled={!canExport || reading}>
          <Download size={14} />下载副本
        </button>
        <input ref={fileInput} hidden type="file" accept=".json,application/json" aria-label="选择剪辑副本文件"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void read(file);
          }} />
        <button type="button" onClick={() => fileInput.current?.click()} disabled={disabled || reading}>
          <FileInput size={14} />{reading ? "读取中…" : "选择副本"}
        </button>
        <button type="button" onClick={onClose} aria-label="关闭剪辑副本"><X size={14} /></button>
      </div>
      {candidate && <div className={styles.copyConfirm}>
        <span>副本版本 {candidate.revision} · 当前版本 {revision} · {candidate.clips.length} 个片段。
          {candidate.revision !== revision && "两个版本不同，请核对镜头和旁白。"}
          恢复将替换本页未保存的编辑，不会直接写入项目。</span>
        <button type="button" disabled={disabled} onClick={restore}>恢复为草稿</button>
      </div>}
      {error && <div className={styles.timelineIssue} role="alert">{error}</div>}
    </section>
  );
}
