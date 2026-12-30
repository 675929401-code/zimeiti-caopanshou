"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, Captions, Check, ChevronRight, Download, FileVideo, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { CAPTION_TEXT_LIMIT, formatCaptionTime, type CaptionRow } from "@/lib/short-drama/timeline-captions";
import { resolveAssemblyFrameSize } from "@/lib/short-drama/final-assembly";
import type { ProductionTimelineClip } from "@/lib/short-drama/production-contracts";
import styles from "./film-caption-editor.module.css";

export interface CaptionEntry {
  clip: ProductionTimelineClip;
  shot: { title: string; sequence: number; narration: string; aspectRatio: string };
  asset: { previewUrl: string };
  row: CaptionRow;
}

export interface LocalFilmPreview {
  assetId: string;
  name: string;
  url: string;
  sequence: number;
}

function SelectLocalVideo({ busy, onSelect, active }: {
  busy: boolean;
  onSelect: (file: File) => void;
  active: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const selection = useRef(0);
  useEffect(() => () => { selection.current++; }, []);
  async function choose(file?: File) {
    if (!file) return;
    const id = ++selection.current;
    setError("");
    if (!/\.mp4$/i.test(file.name) || (file.type && file.type !== "video/mp4") || file.size < 12) {
      setError("请选择可播放的 MP4 视频");
      return;
    }
    try {
      const signature = await file.slice(4, 8).text();
      if (selection.current !== id) return;
      if (signature !== "ftyp") { setError("文件格式不符，请选择 MP4 视频"); return; }
      onSelect(file);
    } catch {
      if (selection.current === id) setError("无法读取这个文件，请重新选择");
    }
  }
  return (
    <div className={styles.localPicker}>
      <input ref={input} type="file" hidden accept=".mp4,video/mp4" aria-label="选择本机 MP4"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          void choose(file);
        }} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>
        <FileVideo size={14} />{active ? "更换本机视频" : "本机选片校对"}
      </button>
      <span>仅预览 MP4，不上传</span>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function shortTime(ms: number) {
  return formatCaptionTime(ms).replace(/^00:/, "");
}

// Keep the active row visible on remount, playback and layout changes. Only
// move the list itself. Scrolling the document would interrupt typing.
function useRevealRow(key: string | number | undefined) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const item = ref.current;
    const parent = item?.parentElement;
    if (!item || !parent) return;
    const reveal = () => {
      const row = item.getBoundingClientRect();
      const list = parent.getBoundingClientRect();
      const left = row.left - list.left - parent.clientLeft;
      const top = row.top - list.top - parent.clientTop;
      if (top < 0) parent.scrollTop += top - 4;
      else if (top + row.height > parent.clientHeight) parent.scrollTop += top + row.height - parent.clientHeight + 4;
      if (left < 0) parent.scrollLeft += left - 4;
      else if (left + row.width > parent.clientWidth) parent.scrollLeft += left + row.width - parent.clientWidth + 4;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(parent);
    observer.observe(item);
    return () => observer.disconnect();
  }, [key]);
  return ref;
}

function issue(row: CaptionRow) {
  if (row.unrenderable) return "字幕多于可显示的帧数，请缩短文字或延长片段";
  if (row.tooFast) return "语速偏快，建议精简字幕或延长片段";
  if (row.tooShort) return "显示时间较短，建议延长片段";
  return "";
}

function ClipPreview({ entry, index, ratio, ratioLabel, localUrl }: {
  entry: CaptionEntry; index: number; ratio: number; ratioLabel: string; localUrl?: string;
}) {
  const { asset, clip, row } = entry;
  const video = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [status, setStatus] = useState("");
  const [padded, setPadded] = useState(false);
  const duration = row.endMs - row.startMs;
  const absolute = row.startMs + time;
  const cue = row.cues.find((item) => item.startMs <= absolute && absolute < item.endMs);
  const activeCue = useRevealRow(cue?.startMs);
  const videoUrl = localUrl || asset.previewUrl;
  const hasVideo = Boolean(videoUrl) && !unavailable;

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const pauseHidden = () => { if (document.hidden) element.pause(); };
    document.addEventListener("visibilitychange", pauseHidden);
    return () => {
      document.removeEventListener("visibilitychange", pauseHidden);
      element.pause();
    };
  }, [hasVideo, videoUrl]);

  function seek(ms: number) {
    const next = Math.max(0, Math.min(ms, duration - 1));
    setTime(next);
    if (video.current?.readyState) video.current.currentTime = clip.startSeconds + next / 1_000;
  }

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    function tick() {
      const element = video.current;
      if (!element || element.paused) return;
      const position = Math.round((element.currentTime - clip.startSeconds) * 1_000);
      if (position >= duration) {
        element.pause();
        element.currentTime = clip.startSeconds;
        setTime(0);
        return;
      }
      setTime(Math.max(0, position));
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, clip.startSeconds, duration]);

  async function togglePlay() {
    const element = video.current;
    if (!element) return;
    if (!element.paused) { element.pause(); return; }
    setStatus("");
    if (time >= duration - 1 || element.ended) seek(0);
    try { await element.play(); }
    catch { setStatus(localUrl ? "播放中断，请重新选择本机视频" : "播放中断，请重试或刷新视频地址"); }
  }

  return (
    <div className={styles.preview}>
      <div className={styles.screen} data-testid="film-caption-screen"
        style={{ aspectRatio: String(ratio), maxWidth: Math.round(278 * ratio) }}>
        {hasVideo ? (
          <video ref={video} src={videoUrl} preload="metadata" playsInline muted={muted}
            onLoadedMetadata={(event) => {
              const element = event.currentTarget;
              if (!element.videoWidth || !Number.isFinite(element.duration)) {
                setStatus("没有可用的视频画面，请更换文件");
                setUnavailable(true);
              } else if (element.duration + 0.05 < clip.endSeconds) {
                setStatus("视频只有 " + element.duration.toFixed(2) + " 秒，短于出点 " + clip.endSeconds.toFixed(2) + " 秒");
                setUnavailable(true);
              } else {
                setPadded(Math.abs(element.videoWidth / element.videoHeight - ratio) / ratio > 0.01);
                element.currentTime = clip.startSeconds + time / 1_000;
              }
            }}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onEnded={() => seek(0)} onError={() => {
              setUnavailable(true);
              setPlaying(false);
              if (localUrl) setStatus("浏览器无法播放这个文件，请换用 H.264 编码的 MP4");
            }}
          />
        ) : <span className={styles.noVideo}>视频暂不可用，可拖动进度校对字幕</span>}
        <span className={styles.screenLabel}>{localUrl ? "本机" : "片段"} {String(index + 1).padStart(2, "0")} · {ratioLabel}</span>
        {cue && <span className={styles.overlay}>{cue.text}</span>}
      </div>
      <div className={styles.transport}>
        <button type="button" disabled={!hasVideo} aria-label={playing ? "暂停片段" : "播放片段"} onClick={() => void togglePlay()}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <input type="range" min={0} max={Math.max(duration - 1, 0)} step={1}
          value={time} aria-label="字幕预览进度" aria-valuetext={formatCaptionTime(absolute)}
          onChange={(event) => seek(Number(event.target.value))} />
        <time>{shortTime(absolute)}</time>
        <button type="button" aria-label={muted ? "打开片段声音" : "关闭片段声音"} disabled={!hasVideo}
          onClick={() => setMuted(!muted)}>{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button>
      </div>
      {status && <p role="status">{status}</p>}
      {padded && hasVideo && <span className={styles.ratioHint}>视频画幅不同，预览按成片比例 {ratioLabel} 补边。</span>}
      <div className={styles.cues} aria-label="字幕时间码">
        {row.cues.length === 0 ? <span>这个片段保留画面和声音，不显示字幕。</span> : row.cues.map((item, i) => (
          <button key={i} ref={item === cue ? activeCue : undefined} type="button" aria-current={item === cue ? "true" : undefined}
            onClick={() => { video.current?.pause(); seek(item.startMs - row.startMs); }}>
            <time>{shortTime(item.startMs)}</time><span>{item.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function FilmCaptionEditor({ entries, srt, busy, onEdit, filename, localPreview, onLocalPreview, selectedId, onSelect }: {
  entries: CaptionEntry[];
  srt: string;
  busy: boolean;
  onEdit: (id: string, patch: Partial<ProductionTimelineClip>) => void;
  filename: string;
  localPreview: LocalFilmPreview | null;
  onLocalPreview: (selection: LocalFilmPreview) => void;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [downloadNotice, setDownloadNotice] = useState("");
  const selectedIndex = Math.max(0, entries.findIndex((item) => item.clip.id === selectedId));
  const entry = entries[selectedIndex];
  const activeRow = useRevealRow(entry?.clip.id);
  if (!entry) return null;
  const { clip, shot, row } = entry;
  const frame = resolveAssemblyFrameSize(entries[0].shot.aspectRatio);
  const localUrl = localPreview?.assetId === clip.assetId ? localPreview.url : undefined;
  const flagged = entries.filter((item) => issue(item.row));
  const count = entries.reduce((sum, item) => sum + item.row.cues.length, 0);

  function nextIssue() {
    const candidates = [...entries.slice(selectedIndex + 1), ...entries.slice(0, selectedIndex + 1)];
    const next = candidates.find((item) => issue(item.row));
    if (next) onSelect(next.clip.id);
  }

  function edit(value: string | undefined) {
    setDownloadNotice("");
    onEdit(clip.id, { captionText: value });
  }

  function download() {
    if (!srt) return;
    const objectUrl = URL.createObjectURL(new Blob([srt], { type: "application/x-subrip;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename + "-字幕草稿.srt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    setDownloadNotice("已导出当前字幕草稿。保存时间线后可跨设备继续。");
  }

  return (
    <div className={styles.editor} data-testid="film-caption-editor">
      <div className={styles.summary}>
        <span><Captions size={18} />{entries.length} 个启用片段 · {count} 条字幕</span>
        {flagged.length > 0 && <button type="button" className={styles.review} onClick={nextIssue}>
          <AlertTriangle size={14} />{flagged.length} 段建议检查<ChevronRight size={14} />
        </button>}
        <button type="button" className={styles.download} disabled={!srt} onClick={download}>
          <Download size={15} />导出草稿 SRT
        </button>
      </div>
      <div className={styles.workspace}>
        <div className={styles.list} role="group" aria-label="按成片顺序选择片段">
          {entries.map((item, i) => (
            <button key={item.clip.id} type="button" ref={i === selectedIndex ? activeRow : undefined}
              aria-pressed={i === selectedIndex} onClick={() => onSelect(item.clip.id)}>
              <span className={styles.index}>{String(i + 1).padStart(2, "0")}</span>
              <span className={styles.item}>
                <strong>{item.shot.title || "镜头 " + item.shot.sequence}</strong>
                <time>{shortTime(item.row.startMs)} · {item.row.cues.length ? item.row.cues.length + " 条" : "无字幕"}</time>
              </span>
              {issue(item.row) ? <AlertTriangle className={styles.flag} size={16} aria-label="建议检查" />
                : i === selectedIndex && <Check size={16} />}
            </button>
          ))}
        </div>
        <div className={styles.copy}>
          <div className={styles.title}>
            <strong>镜头 {shot.sequence} · {shot.title}</strong>
            <span>{clip.captionText === undefined ? "跟随旁白" : row.cues.length ? "已自定义" : "无字幕"}</span>
          </div>
          <time>{shortTime(row.startMs)} – {shortTime(row.endMs)} · {((row.endMs - row.startMs) / 1_000).toFixed(2)} 秒</time>
          <textarea aria-label="当前片段字幕" value={clip.captionText ?? shot.narration}
            disabled={busy} maxLength={CAPTION_TEXT_LIMIT} rows={5} placeholder="输入字幕，留空可保留无字幕画面"
            onChange={(event) => edit(event.target.value)} />
          <div className={styles.actions}>
            <button type="button" disabled={busy || clip.captionText === undefined} onClick={() => edit(undefined)}>
              <RotateCcw size={13} />恢复旁白
            </button>
            <button type="button" disabled={busy || !row.cues.length} onClick={() => edit("")}>清空字幕</button>
            <span>{row.readingSpeed.toFixed(1)} 字/秒</span>
          </div>
          <div className={styles.help} data-warning={Boolean(issue(row))} role="status">
            {issue(row) || "按片段时长自动分行和计时，仅修改这一次出场的字幕。"}
          </div>
        </div>
        <div className={styles.monitor}>
          <ClipPreview key={[clip.id, clip.startSeconds, clip.endSeconds, localUrl || entry.asset.previewUrl].join("|")}
            entry={entry} index={selectedIndex} ratio={frame.width / frame.height}
            ratioLabel={entries[0].shot.aspectRatio} localUrl={localUrl} />
          <SelectLocalVideo key={clip.id} active={Boolean(localUrl)} busy={busy}
            onSelect={(video) => onLocalPreview({ assetId: clip.assetId, name: video.name,
              url: URL.createObjectURL(video), sequence: shot.sequence })} />
        </div>
      </div>
      {downloadNotice && <p className={styles.feedback} role="status">{downloadNotice}</p>}
    </div>
  );
}
