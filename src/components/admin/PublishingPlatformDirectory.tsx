"use client";

import { useEffect, useState } from "react";
import { publishingContentModeLabels } from "@/lib/publishing-platform-scene";
import { safeLocalStorageGet } from "@/lib/utils";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import styles from "./PublishingAdminTab.module.css";

type DirectoryRow = {
  key: string;
  name: string;
  region: "domestic" | "international";
  metadataVerified: boolean;
  channels: {
    delivery: string;
    connectionAllowed: boolean;
    publishAllowed: boolean;
    modes: (keyof typeof publishingContentModeLabels)[];
    maxTitle?: number;
    maxImages?: number;
    videoCoverRequired: boolean;
  }[];
  note: string;
};

export function PublishingPlatformDirectory({ visible, version, accessEpoch }: {
  visible: readonly string[]; version: number; accessEpoch?: string;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<DirectoryRow[] | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setRows(null); setError(false);
    void fetch("/api/admin/publishing/native?view=platforms", {
      cache: "no-store", signal: controller.signal, headers: { Authorization: "Bearer " + (safeLocalStorageGet(STORAGE_KEYS.AUTH_TOKEN) || "") },
    }).then(async response => {
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.platforms)) throw new Error("DIRECTORY_UNAVAILABLE");
      if (!controller.signal.aborted) setRows(data.platforms);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [open, version, accessEpoch, refresh]);

  const order = new Map(visible.map((key, index) => [key, index]));
  const ranked = rows ? [...rows].sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity)) : [];

  return <details className={styles.panel} data-testid="publishing-platform-scenes" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>核对 14 个平台的发布场景</summary>
    {open && <>
      <div className={styles.sectionHeading}>
        <p>连接状态、发布能力和内容要求来自会员端当前使用的目录。这里显示已保存的平台名单和顺序。</p>
        <button type="button" className={styles.button} onClick={() => setRefresh(value => value + 1)} disabled={!rows && !error}>重新核对</button>
      </div>
      {error ? <p role="alert">平台目录暂时无法核对，可以重试。</p> : rows ? <div className={styles.directoryScroll}>
        <table className={styles.directoryTable}><thead><tr><th scope="col">平台</th><th scope="col">可用通道</th><th scope="col">当前内容要求</th><th scope="col">发布说明</th></tr></thead>
          <tbody>{ranked.map(row => <tr key={row.key} data-testid={"publishing-directory-" + row.key}>
            <th scope="row"><strong>{row.name}</strong><small>{order.has(row.key) ? "会员已显示" : "会员已隐藏"} · {row.region === "domestic" ? "国内" : "国际"}</small></th>
            <td>{row.channels.map(channel => <div key={channel.delivery}><strong>{channel.delivery}</strong><small>{channel.publishAllowed ? "可执行，仍需核对账号授权" : channel.connectionAllowed ? "可连接，执行未开放" : "连接未就绪"}</small></div>)}</td>
            <td>{row.channels.map(channel => <div key={channel.delivery}><span>{channel.modes.length ? channel.modes.map(mode => publishingContentModeLabels[mode]).join("、") : "等待平台返回规则"}</span>
              <small>{[channel.maxTitle === 0 ? "无独立标题" : channel.maxTitle !== undefined ? "标题 ≤ " + channel.maxTitle : "", channel.maxImages ? "图片 ≤ " + channel.maxImages + " 张" : "", channel.videoCoverRequired ? "视频需要封面" : ""].filter(Boolean).join(" · ")}</small></div>)}</td>
            <td><span>{row.note}</span>{!row.metadataVerified && <small>供应商目录规则待核验</small>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p role="status">正在核对实际平台目录…</p>}
    </>}
  </details>;
}
