"use client";
/* Local object URLs cannot use the image optimizer. */
/* eslint-disable @next/next/no-img-element */
import { useRef, useState } from "react";
import { FileImage, Film, FolderInput, Hash, ImagePlus, Info, Maximize2, Plus, Trash2, Upload, X } from "lucide-react";
import type { PublishingStudioController } from "./types";
import { fileSize } from "./StudioPrimitives";
import { StudioMediaLightbox } from "./StudioMediaLightbox";
import { SelectedThumbnail, useStudioPreviewUrl } from "./StudioThumbnail";
import styles from "./Studio.module.css";
export function MediaPanel({ work }: { work: PublishingStudioController }) {
  const input = useRef<HTMLInputElement>(null);
  const inlineVideo = useRef<HTMLVideoElement>(null);
  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState<{ id: string; lastId: string }>();
  const [zoomOrigin, setZoomOrigin] = useState<DOMRect | null>(null);
  const last = work.draft.media.at(-1);
  const active = (selection && selection.lastId === last?.id && work.draft.media.find(item => item.id === selection.id)) || last;
  const previewUrl = useStudioPreviewUrl(active);
  const ratio = active?.width && active.height ? active.width / active.height : 16 / 9;
  const portrait = ratio < 1;
  const format = Math.abs(ratio - 16 / 9) < 0.01 ? "16:9" : Math.abs(ratio - 9 / 16) < 0.01 ? "9:16" : ratio === 1 ? "1:1" : "";
  const video = work.draft.contentType === "video";
  const openImport = () => void work.openImport();
  const add = (files: File[]) => { if (files.length) void work.addFiles(files); };

  return <section className={styles.mediaColumn} aria-label="本次素材">
    <input ref={input} type="file" className={styles.hiddenInput} data-testid="studio-media-input" aria-label="选择发布素材"
      accept={video ? "video/mp4,.mp4" : "image/jpeg,image/png,image/webp"} multiple onChange={event => {
        add(Array.from(event.target.files || []));
        event.target.value = "";
      }} />
    {!active ? <div className={styles.dropzone} data-dragging={dragging}
      onDragOver={event => { event.preventDefault(); if (!work.busy) setDragging(true); }}
      onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false); }}
      onDrop={event => {
        event.preventDefault();
        setDragging(false);
        if (!work.busy) add(Array.from(event.dataTransfer.files));
      }}>
      <div className={styles.emptyMediaArt} aria-hidden="true">{video ? <Film size={31} strokeWidth={1.55} /> : <FileImage size={31} strokeWidth={1.55} />}</div>
      <div className={styles.dropzoneContent}>
        <h3>{video ? "添加视频" : "添加图片"}</h3>
        <p>{video ? "拖入 MP4 成片，或选择本地视频。" : "拖入 JPG、PNG 或 WebP 图片。"}</p>
        <div className={styles.mediaEntryActions}>
          <button type="button" className={styles.primaryButton} disabled={!!work.busy} onClick={() => input.current?.click()}><Upload size={15} />选择{video ? "视频" : "图片"}</button>
          <button type="button" className={styles.button} data-testid="studio-import-button" disabled={!!work.busy} onClick={openImport}><FolderInput size={16} />从已有作品导入</button>
        </div>
      </div>
    </div> : <>
      <div className={styles.preview}>
        <div className={styles.previewStage} style={{ aspectRatio: String(ratio) }}
          data-shape={portrait ? "portrait" : ratio === 1 ? "square" : "landscape"}>
          {portrait && previewUrl && active.kind === "image" &&
            <img className={styles.previewBackdrop} src={previewUrl} alt="" aria-hidden="true" />}
          {portrait && previewUrl && active.kind === "video" &&
            <video key={previewUrl} src={previewUrl + "#t=0.1"} className={styles.previewBackdrop}
              muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" disablePictureInPicture />}
          {previewUrl ? active.kind === "video"
            ? <video ref={inlineVideo} data-testid="studio-media-preview" src={previewUrl} controls playsInline preload="metadata" poster={work.draft.cover?.url} />
            : <img data-testid="studio-media-preview" src={previewUrl} alt={active.displayTitle || active.name} />
            : <span>{active.error || "正在读取素材…"}</span>}
        </div>
        <div className={styles.previewCaption}>
          <div><strong title={active.name}>{active.displayTitle || active.name}</strong><span>{fileSize(active.size)}{active.width && active.height ? ` · ${active.width} × ${active.height}` : ""}{active.width && active.height && format ? " · " + format : ""}{active.duration ? ` · ${Math.round(active.duration)} 秒` : ""}</span></div>
          {active.url && <button type="button" className={styles.iconButton} aria-label="放大预览素材" onClick={event => {
            inlineVideo.current?.pause();
            const card = event.currentTarget.closest(`.${styles.preview}`);
            setZoomOrigin((card ?? event.currentTarget).getBoundingClientRect());
          }}><Maximize2 size={16} /></button>}
          <button type="button" className={styles.iconButton} aria-label={`移除素材 ${active.displayTitle || active.name}`} disabled={!!work.busy} onClick={() => work.removeMedia(active.id)}><Trash2 size={16} /></button>
        </div>
      </div>
      <div className={styles.thumbnails}>
        {work.draft.media.map(item => <button type="button" key={item.id} aria-label={`预览 ${item.displayTitle || item.name}`} aria-pressed={active.id === item.id} className={styles.thumbnail} onClick={() => setSelection({ id: item.id, lastId: last?.id ?? item.id })}>
          <SelectedThumbnail media={item} />
        </button>)}
        <button type="button" className={styles.thumbnail} disabled={!!work.busy} aria-label="继续添加素材" onClick={() => input.current?.click()}><Plus size={20} /></button>
      </div>
    </>}
    <p className={styles.mediaHint}><Info size={14} />{active ? active.stage === "provider" ? "素材已传至发布平台，最终状态以发布记录为准。" : active.stage === "main" ? "已选入本站作品，确认发布后按通道传输。" : "素材当前仅在本地预览，保存或发布时才会传输。" : "素材与文案仅属于这份发布稿。"}</p>
    {video && work.draft.media.length > 1 && <p className={styles.mediaHint}><Info size={14} />已选入多条视频，请在各账号的单独调整中选择一条。</p>}
    {active && <button type="button" className={styles.quietButton} data-testid="studio-import-button" disabled={!!work.busy} onClick={openImport}><FolderInput size={16} />从已有作品导入</button>}
    {active && previewUrl && zoomOrigin && <StudioMediaLightbox media={{ ...active, name: active.displayTitle || active.name, url: previewUrl }} cover={work.draft.cover?.url} origin={zoomOrigin} onClose={() => setZoomOrigin(null)} />}
  </section>;
}

export function CommonContent({ work }: { work: PublishingStudioController }) {
  const coverInput = useRef<HTMLInputElement>(null); const [topicText, setTopicText] = useState("");
  const addTopics = () => { const topics = topicText.split(/[\s,，#]+/u).filter(Boolean); if (topics.length) { work.patchDraft({ topics: [...new Set([...work.draft.topics, ...topics])] }); setTopicText(""); } };

return <section className={styles.commonContent} aria-label="公共内容">    <div className={styles.editorSection}><div className={styles.sectionHeading}><h2>内容编辑</h2><span>所有账号的公共内容</span></div><label className={styles.field}><span className={styles.fieldLabel}>标题<small>{work.draft.title.length} 字</small></span><input className={styles.input} data-testid="studio-title" value={work.draft.title} disabled={!!work.busy} placeholder="给作品一个清晰的标题" onChange={event => work.patchDraft({ title: event.target.value })} /></label><label className={styles.field}><span className={styles.fieldLabel}>正文<small>{work.draft.body.length} 字</small></span><textarea className={styles.textarea} data-testid="studio-body" value={work.draft.body} disabled={!!work.busy} placeholder="写下你想分享的内容…" onChange={event => work.patchDraft({ body: event.target.value })} /></label><div className={styles.field}><label className={styles.fieldLabel} htmlFor="studio-topics">话题<small>输入后按回车添加</small></label><div className={styles.inline}><input id="studio-topics" data-testid="studio-topics" className={styles.input} value={topicText} disabled={!!work.busy} placeholder="# 添加相关话题" onChange={event => setTopicText(event.target.value)} onBlur={addTopics} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); addTopics(); } }} /><button type="button" aria-label="添加话题" className={styles.button} disabled={!!work.busy || !topicText.trim()} onClick={addTopics}><Hash size={16} /></button></div>{!!work.draft.topics.length && <div className={styles.topics}>{work.draft.topics.map(topic => <span className={styles.topic} key={topic}>#{topic}<button type="button" aria-label={`移除话题 ${topic}`} onClick={() => work.patchDraft({ topics: work.draft.topics.filter(item => item !== topic) })} disabled={!!work.busy}><X size={12} /></button></span>)}</div>}</div></div>
    {work.draft.contentType !== "text" && <div className={styles.editorSection}><div className={styles.sectionHeading}><h2>封面</h2><span>{work.draft.contentType === "video" ? "随视频一起发布" : "按平台实际能力使用"}</span></div><div className={styles.cover}><div className={styles.coverPreview}>{work.draft.cover?.url ? <img src={work.draft.cover.url} data-testid="studio-cover-preview" alt="本次发布封面" /> : <ImagePlus size={25} strokeWidth={1.3} />}</div><div className={styles.coverCopy}><p>{work.draft.cover ? work.draft.cover.name : "选择与本次作品对应的封面。"}</p><button type="button" className={styles.smallButton} disabled={!!work.busy} onClick={() => coverInput.current?.click()}><ImagePlus size={14} />{work.draft.cover ? "更换封面" : "选择封面"}</button>{work.draft.cover && <button type="button" className={styles.quietButton} disabled={!!work.busy} onClick={() => work.patchDraft({ cover: undefined })}>移除封面</button>}</div><input type="file" ref={coverInput} className={styles.hiddenInput} data-testid="studio-cover-input" aria-label="选择发布封面" accept="image/jpeg,image/png,image/webp" onChange={event => { const file = event.target.files?.[0]; if (file) void work.setCover(file); event.target.value = ""; }} /></div></div>}
  </section>;
}
