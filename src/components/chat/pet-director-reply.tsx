"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Copy, Film, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { copyToClipboard } from "@/lib/utils";
import { petDeliveryText, petNarration, petSegmentText, reviewPetDirectorReply } from "@/lib/pet-director-delivery";
import { isChatPromptDeliveryMessageReady } from "@/lib/chat-prompt-delivery-state";
import { StructuredStoryboardHandoff } from "./structured-storyboard-handoff";
import type { ChatMessage } from "./message-item";
import styles from "./pet-director-reply.module.css";

function CopyButton({ label, value, scope = "" }: { label: string; value: string; scope?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      if (await copyToClipboard(value)) {
        setCopied(true);
        toast.success(scope + label.replace(/^复制/u, "") + "已复制");
        return;
      }
    } catch { /* Keep the displayed text selectable when clipboard access is denied. */ }
    toast.error("复制失败，请选中正文手动复制或允许访问剪贴板。");
  }
  return <button type="button" className={styles.copy} aria-label={scope + label} onClick={copy}>
    {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    {copied ? "已复制" : label}
  </button>;
}

function Prompt({ title, text, scope, video = false }: { title: string; text: string; scope: string; video?: boolean }) {
  const Icon = video ? Film : ImageIcon;
  return <div className={styles.prompt}>
    <div className={styles.row}>
      <strong><Icon size={16} aria-hidden="true" />{title}</strong>
      <CopyButton label="复制" scope={scope + title} value={text} />
    </div>
    <div className={styles.text}>{text}</div>
  </div>;
}

export function PetDirectorReply({ message, messages, agentId, conversationId, ownerUserId, fontSize, children }: {
  message: ChatMessage; messages?: ChatMessage[]; agentId: string; conversationId?: string;
  ownerUserId?: string; fontSize?: number; children: ReactNode;
}) {
  const result = useMemo(() => reviewPetDirectorReply(message, messages), [message, messages]);
  if (!result.ready) {
    // A question or a stop receipt must remain readable as ordinary chat.
    if (!isChatPromptDeliveryMessageReady(message) || !/(?:生图|视频)\s*(?:提示词|prompt)|^\s*\d+[.、]【/imu.test(message.content)) return children;
    return <>
      <div className={styles.issue} role="status">
        <strong>暂不能推送</strong><span>{result.reason}</span>
        {result.repair && <CopyButton value={result.repair} label="复制修复要求和原卡" />}
      </div>
      {children}
    </>;
  }
  const { plan } = result;
  const { segments, settings } = plan;
  const assets = plan.visualAssetPlan?.assets || [];
  return <section className={styles.delivery} aria-label="萌宠分镜稿" style={{ fontSize: fontSize || 16 }}>
    <div className={styles.summary}>
      <div className={styles.row}>
        <strong>共 {segments.length} 段 · 每段 {settings.targetDurationSeconds} 秒 · {settings.aspectRatio}</strong>
        <CopyButton label="复制全部" value={petDeliveryText(plan)} />
      </div>
      <div className={styles.actions}>
        <CopyButton label="复制分段文案" value={segments.map(petNarration).join("\n\n")} />
        <CopyButton label="复制全部生图词" value={segments.map(s => s.imagePrompt).join("\n\n")} />
        <CopyButton label="复制全部视频词" value={segments.map(s => s.videoPrompt).join("\n\n")} />
      </div>
      <StructuredStoryboardHandoff required message={message} conversationId={conversationId} ownerUserId={ownerUserId} expectedAgentId={agentId} />
    </div>
    {assets.length > 0 && <details className={styles.card} open>
      <summary>角色参考 · {assets.length} 份三视图提示词</summary>
      {assets.map(asset => <Prompt key={asset.id} title={asset.name + " · 三视图"} scope="角色参考" text={asset.referencePrompts[0].prompt} />)}
    </details>}
    {segments.map(segment => {
      const label = "第 " + segment.sourceIndex + " 段";
      return <article key={segment.segmentId} className={styles.card} aria-label={label}>
        <div className={styles.heading}>
          <div className={styles.row}>
            <strong>{label}</strong>
            <div className={styles.actions}>
              <CopyButton label="复制文案" scope={label} value={segment.narration} />
              <CopyButton label="复制本段" scope={label} value={petSegmentText(segment)} />
            </div>
          </div>
          <div className={styles.text}>{segment.narration}</div>
        </div>
        <Prompt scope={label} title="生图提示词" text={segment.imagePrompt} />
        <Prompt scope={label} title="图生视频提示词" text={segment.videoPrompt} video />
      </article>;
    })}
    <details className={styles.original}>
      <summary>查看原始回复</summary>
      <div className={styles.text}>{message.content}</div>
    </details>
  </section>;
}
