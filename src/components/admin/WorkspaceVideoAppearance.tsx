"use client";

import { notifyWorkspaceUpdate } from "@/lib/workspace-updates";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_VIDEO_PAGE_APPEARANCE, VIDEO_PAGE_HEADING_RANGES, readVideoPageAppearance, videoPageHeadingStyles, type VideoPageAppearance } from "@/lib/video-page-appearance";
import styles from "./workspace-configuration.module.css";

type Snapshot = { config: VideoPageAppearance; revision: string };
const endpoint = "/api/settings/video-page";
const numericFields = [
  { key: "titleSize", label: "标题字号" },
  { key: "descSize", label: "副标题字号" },
  { key: "titleOffsetY", label: "标题垂直偏移" },
  { key: "descOffsetY", label: "副标题垂直偏移" },
] as const;

async function readSnapshot(response: Response): Promise<Snapshot> {
  const value = await response.json().catch(() => null);
  if (!response.ok || !value?.config || typeof value.revision !== "string") {
    throw new Error(value?.error || "视频页面设置暂时无法读取");
  }
  return { config: readVideoPageAppearance(value.config, true), revision: value.revision };
}

export function WorkspaceVideoAppearance({ token, unlocked, canEdit, onUnlock, onDirtyChange }: {
  token: string; unlocked: boolean; canEdit: boolean; onUnlock?: () => void; onDirtyChange?: (value: boolean) => void;
}) {
  const [saved, setSaved] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<VideoPageAppearance | null>(null);
  const [busy, setBusy] = useState<"load" | "save" | "">("load");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const dirty = Boolean(saved && draft && JSON.stringify(saved.config) !== JSON.stringify(draft));
  const editable = unlocked && canEdit && !busy;
  const headingStyles = videoPageHeadingStyles(draft ?? DEFAULT_VIDEO_PAGE_APPEARANCE);

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy("load"); setError(""); setNotice("");
    try {
      const snapshot = await readSnapshot(await fetch(endpoint, { cache: "no-store", signal }));
      if (signal?.aborted) return;
      setSaved(snapshot); setDraft(snapshot.config);
    } catch (cause) { if (!signal?.aborted) setError((cause as Error).message); }
    finally { if (!signal?.aborted) setBusy(""); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editable || !draft || !saved || !dirty) return;
    setNotice(""); setError(""); setBusy("save");
    try {
      const config = readVideoPageAppearance(draft, true);
      const written = await readSnapshot(await fetch(endpoint, {
        method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ config, expectedRevision: saved.revision }),
      }));
      const current = await readSnapshot(await fetch(endpoint, { cache: "no-store" }));
      if (current.revision !== written.revision) throw new Error("保存后读取到了更新版本，请重新核对");
      notifyWorkspaceUpdate("video-appearance");
      setSaved(current); setDraft(current.config); setNotice("已保存，打开的视频创作页会自动更新。");
    } catch (cause) { setError((cause as Error).message || "保存结果待核对"); }
    finally { setBusy(""); }
  }

  return <section className={styles.panel} data-testid="workspace-video-appearance" id="workspace-video-appearance">
    <div className={styles.panelHead}><div><h3>视频页标题与样式</h3><p>调整会员在 AI 视频创作页顶部看到的标题、副标题和样式。</p></div>
      <button type="button" className={styles.button} disabled={Boolean(busy)} onClick={() => { if (!dirty || window.confirm("放弃未保存的页面设置并重新读取？")) void load(); }}>重新读取</button>
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {notice && <p role="status" className={styles.success}>{notice}</p>}
    {draft ? <form onSubmit={(event) => void save(event)}>
      <div className={styles.appearance}>
        <fieldset className={styles.fields} disabled={!editable}>
          <label>页面标题<input value={draft.title} maxLength={48} required onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
          <label>页面副标题<input value={draft.description} maxLength={120} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
          {(["titleColor", "descColor"] as const).map(key => <label key={key}>{key === "titleColor" ? "标题颜色" : "副标题颜色"}<input value={draft[key]} maxLength={7} placeholder="留空跟随主题" onChange={event => setDraft({ ...draft, [key]: event.target.value })} /></label>)}
          {numericFields.map(field => <label key={field.key}>{field.label} <span>{draft[field.key]} px</span><input type="range" min={VIDEO_PAGE_HEADING_RANGES[field.key][0]} max={VIDEO_PAGE_HEADING_RANGES[field.key][1]} value={draft[field.key]} onChange={event => setDraft({ ...draft, [field.key]: Number(event.target.value) })} /></label>)}
        </fieldset>
        <div className={styles.appearancePreview}>
          <span>标题预览</span>
          <div style={headingStyles.heading}>
            <strong style={headingStyles.title}>{draft.title}</strong>
            {draft.description && <p style={headingStyles.subtitle}>{draft.description}</p>}
          </div>
        </div>
      </div>
      <div className={styles.panelFoot}>
        <span>{dirty ? "有未保存修改" : "与当前设置一致"}</span>
        <div className={styles.actions}>
          <button type="button" className={styles.button} disabled={!editable} onClick={() => setDraft({ ...DEFAULT_VIDEO_PAGE_APPEARANCE })}>恢复默认值</button>
          {canEdit && !unlocked ? <button type="button" className={styles.button} onClick={onUnlock}>解锁后编辑</button>
            : <button type="submit" className={styles.primary} disabled={!editable || !dirty}>{busy === "save" ? "保存并核对中…" : "保存页面设置"}</button>}
        </div>
      </div>
    </form> : busy === "load" && <p role="status" className={styles.info}>正在读取页面设置…</p>}
  </section>;
}
