"use client";

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import styles from "./workspace-configuration.module.css";

type ToolStatus = { available: boolean; unitPrice: number | null; unit: string; processingMode?: string };
const tools = [
  { key: "text", tab: "text", label: "文案提取" },
  { key: "video", tab: "video", label: "视频提取" },
  { key: "formatter", tab: "format", label: "文字排版" },
  { key: "segmenter", tab: "segment", label: "智能分段" },
] as const;

export function WorkspaceToolboxStatus({ token, refreshKey, unlocked, onUnlock }: {
  token: string; refreshKey: string; unlocked: boolean; onUnlock?: () => void;
}) {
  const [catalog, setCatalog] = useState<Record<string, ToolStatus> | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setCatalog(null); setError(false);
    if (!unlocked) return () => controller.abort();
    async function read() {
      try {
        const response = await fetch("/api/admin/plugins/toolbox-status", {
          headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok || !tools.every(tool => typeof body.items?.[tool.key]?.available === "boolean")) throw new Error("TOOL_CATALOG_UNAVAILABLE");
        if (!controller.signal.aborted) setCatalog(body.items);
      } catch { if (!controller.signal.aborted) setError(true); }
    }
    void read();
    return () => controller.abort();
  }, [token, attempt, refreshKey, unlocked]);

  return <section className={styles.panel} data-testid="workspace-toolbox-status">
    <div className={styles.panelHead}><div><h3>会员端工具</h3><p>读取会员页实际使用的服务状态与公开价格。</p></div>
      {unlocked ? <button type="button" className={styles.button} onClick={() => setAttempt(value => value + 1)}>重新核对</button>
        : <button type="button" className={styles.button} onClick={onUnlock}>解锁后核对</button>}</div>
    {unlocked && error && <p role="alert" className={styles.error}>工具配置暂时无法读取，请重新核对。</p>}
    <div className={styles.toolList}>{tools.map(tool => {
      const item = unlocked ? catalog?.[tool.key] : undefined;
      return <a key={tool.key} href={"/tools?tab=" + tool.tab} target="_blank" rel="noopener noreferrer">
        <strong>{tool.label}</strong>
        <small>{item ? item.processingMode === "local_rules" ? "本地处理 · 免费"
          : item.available && item.unitPrice !== null ? "服务已配置 · ¥" + item.unitPrice + " / " + item.unit : "服务暂不可用"
          : !unlocked ? "解锁后可核对" : error ? "状态读取失败" : "正在读取状态"}</small><ExternalLink size={14} aria-hidden="true" />
      </a>;
    })}</div>
  </section>;
}
