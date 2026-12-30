"use client";

import React, { useState, useEffect } from "react";
import { AlertCircle, Check, CheckCircle2, Copy, Loader2, Volume2, VolumeX, Trash2, RotateCw, Palette, Pencil, Save } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { copyToClipboard, resolveAgentAvatarUrl } from "@/lib/utils";
import { reportChatReplyIssue } from "@/lib/diagnostic-sentry";
import { ReasoningBlock } from "@/components/chat/reasoning-block";
import { storyboardPromptVisibleText } from "@/lib/storyboard-prompt-draft";
import { officialStoryboardDirectorIdentity } from "@/lib/storyboard-director-identity";
import { StreamingContentWrapper } from "@/components/chat/message-content";
import { isPetDirector } from "@/lib/pet-director-delivery";
import { PetDirectorReply } from "@/components/chat/pet-director-reply";
import { VideoPromptHandoff, type VideoPromptHandoffHandle } from "@/components/chat/video-prompt-handoff";
import { ImageGallery, type GeneratedImage } from "@/components/chat/image-gallery";
import type { OutputStyle } from "@/types/coze";
import { resolveAgentPromptPushTarget } from "@/lib/storyboard-prompt-push-capability";
import { bipStep } from "@/lib/business-ip/catalog";
import { businessIpMemberVisibleText } from "@/lib/business-ip/business-profile";

/**
 * message-item.tsx — 消息气泡 + 操作按钮
 * 从 chat-view.tsx 提取，负责单条消息的完整渲染和交互
 */

// ======================== 类型定义 ========================

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  displayContent?: string;
  agentId?: string;
  agentName?: string;
  agentIconUrl?: string;
  reasoningContent?: string;
  isStreaming?: boolean;
  streamStatus?: string;
  reasoningComplete?: boolean;
  timestamp?: number;
  images?: string[];
  generatedImages?: GeneratedImage[]; // 生图模型输出
  error?: string; // 发送失败时的错误信息
}


// Keep the clock independent of the transcript and out of the live region.
// No generated text or estimated completion time is implied by a heartbeat.
function ChatWaitElapsed({ startedAt }: { startedAt: number }) {
  const elapsed = () => Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const [seconds, setSeconds] = useState(elapsed);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  if (!seconds) return null;
  return (
    <span aria-hidden="true" data-testid="chat-wait-elapsed" className="chat-wait-elapsed tabular-nums">
      已用 {seconds} 秒
    </span>
  );
}


/** 提取纯文本内容（去掉 markdown 语法） */
function extractPureText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, '').replace(/```/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/!\[([^\]]*)\]\([^\)]+\)/g, '')
    .replace(/\[([^\]]*)\]\([^\)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

/** 根据智能体名称推断协同指令 */
export function inferAgentInstruction(agentName: string): string {
  const name = agentName.toLowerCase();
  if (name.includes('质检') || name.includes('审核') || name.includes('检查') || name.includes('校对')) return '请对以上文案进行质量检查，指出问题并给出改进建议';
  if (name.includes('选题') || name.includes('策划') || name.includes('规划')) return '请基于以上内容进行选题策划';
  if (name.includes('优化') || name.includes('改写') || name.includes('润色') || name.includes('精修') || name.includes('修改')) return '请优化改写以上内容';
  if (name.includes('裂变') || name.includes('扩展') || name.includes('衍生') || name.includes('延伸')) return '请基于以上内容进行裂变扩展创作';
  if (name.includes('翻译') || name.includes('translate')) return '请将以上内容翻译为对应语言';
  if (name.includes('摘要') || name.includes('总结') || name.includes('提炼')) return '请对以上内容进行总结提炼';
  if (name.includes('视频') || name.includes('脚本') || name.includes('分镜')) return '请基于以上内容创作视频脚本';
  if (name.includes('标题') || name.includes('headline')) return '请为以上内容生成吸引人的标题';
  if (name.includes('排版') || name.includes('格式')) return '请对以上内容进行排版优化';
  if (name.includes('匹配') || name.includes('推荐')) return '请基于以上内容进行智能匹配推荐';
  if (name.includes('架构') || name.includes('设计') || name.includes('工程师')) return '请基于以上内容进行架构设计';
  if (name.includes('钩子') || name.includes('开头') || name.includes('hook')) return '请为以上内容设计吸引人的3秒钩子';
  return '请执行你的专业任务';
}

// ======================== ObjectStorageImage (also used by MessageBubble) ========================

function ObjectStorageImage({ storageKey, index }: { storageKey: string; index: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadUrl = async () => {
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem("auth_token") : null;
        const headers: Record<string, string> = {};
        if (token) headers["Authorization"] = `Bearer ${token}`;
        const res = await fetch(`/api/file?key=${encodeURIComponent(storageKey)}`, { headers });
        if (!res.ok) throw new Error("Failed to get signed URL");
        const data = await res.json();
        if (!cancelled && data.url) setSrc(data.url);
        else if (!cancelled) setError(true);
      } catch {
        if (!cancelled) setError(true);
      }
    };
    loadUrl();
    return () => { cancelled = true; };
  }, [storageKey]);

  if (error) return <span className="text-[var(--text-secondary)] text-xs">[图片加载失败]</span>;
  if (!src) return <span className="text-[var(--text-secondary)] text-xs animate-pulse">[加载中...]</span>;

  return (
    <a key={`objimg-${index}`} href={src} target="_blank" rel="noopener noreferrer">
      <img src={src} alt={`图片 ${index + 1}`} className="max-w-[280px] max-h-[280px] rounded-lg border border-[var(--border)] cursor-pointer hover:opacity-80 transition-opacity object-cover my-1" loading="lazy" />
    </a>
  );
}

const SAFE_INLINE_CHAT_IMAGE = /^data:image\/(?:png|jpe?g|webp|gif);base64,/i;
const MAX_INLINE_CHAT_IMAGE_CHARS = 12 * 1024 * 1024;

function MessageImage({ value, index }: { value: string; index: number }) {
  if (SAFE_INLINE_CHAT_IMAGE.test(value) && value.length <= MAX_INLINE_CHAT_IMAGE_CHARS) {
    return (
      <a href={value} target="_blank" rel="noopener noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={value} alt={`图片 ${index + 1}`} className="max-w-[280px] max-h-[280px] rounded-lg border border-[var(--border)] cursor-pointer hover:opacity-80 transition-opacity object-cover my-1" loading="lazy" />
      </a>
    );
  }
  return <ObjectStorageImage storageKey={value} index={index} />;
}

// ======================== MessageBubble ========================

const MessageBubble = React.memo(function MessageBubble({ message, allMessages, onRetry, onContinue, onDelete, onEdit, fontSize, outputStyle, onStyleChange, onSaveStyleAsTemplate, responseFormat, primaryAgentId, conversationId, ownerUserId, processingInBackground }: { message: ChatMessage; processingInBackground?: boolean; allMessages?: ChatMessage[]; onRetry?: () => void; onContinue?: () => void; onDelete?: () => void; onEdit?: (content: string) => void; fontSize?: number; outputStyle?: OutputStyle; onStyleChange?: (style: OutputStyle) => void; onSaveStyleAsTemplate?: () => void; responseFormat?: string; primaryAgentId?: string; conversationId?: string; ownerUserId?: string }) {
  const isUser = message.role === "user";
  const agentId = message.agentId || primaryAgentId;
  const promptPushTarget = resolveAgentPromptPushTarget(agentId, outputStyle);
  const hasStoryboardPromptPush = promptPushTarget === "storyboard-workbench";
  const videoHandoffRef = React.useRef<VideoPromptHandoffHandle>(null);
  // Assistant placeholders are mounted before the first delta. Once a row has
  // participated in streaming, never add the generic opacity/translate entry
  // animation later when isStreaming flips to false at completion.
  const [skipEntryAnimation] = useState(() => !isUser && !!message.isStreaming);
  const [copied, setCopied] = useState(false);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const feedbackScopeDescription = React.useId();
  const feedbackInFlight = React.useRef(false);
  const [feedback, setFeedback] = useState<{ state: "idle" | "sending" | "failed" } | { state: "received"; receipt: string }>({ state: "idle" });
  const isFailed = (message.content?.startsWith("发送失败：") || !!message.error) ?? false;
  const isLongUserPaste = isUser && (message.content || "").replace(/\s/g, "").length >= 180;
  const rawVisibleText = !isUser && officialStoryboardDirectorIdentity(agentId) ? storyboardPromptVisibleText(message.content || "") : message.displayContent ?? message.content ?? "";
  const visibleText = !isUser && bipStep(message.agentId || primaryAgentId)
    ? businessIpMemberVisibleText(rawVisibleText)
    : rawVisibleText;
  const recordedError = message.error?.trim() || "";
  const legacyFailure = !isUser && /^(?:⚠\s*)?(?:与模型通道的连接中断，最终结果暂未确认|回复连接已结束，最终结果暂未确认)/u.test(visibleText);
  const failure = recordedError || (legacyFailure ? visibleText : "");
  const isOutcomeUnknown = /未收到完整回复|站内积分结算失败|回复保存到会话时失败|上游返回 503|(?:最终结果|结果|终态).{0,12}(?:暂未确认|不明)|避免重复发送|禁止重复提交|RECONCILIATION_REQUIRED|RESULT_UNKNOWN/u.test(failure);
  const canRetrySafely = Boolean(onRetry && !isOutcomeUnknown);
  // While the server confirms this last request is running, its combined
  // stop/processing receipt is displayed once at the composer.
  const stoppedLocally = !isUser && failure.includes("已停止接收");
  const errorLabel = stoppedLocally ? "已停止实时接收，请在对话历史中核对最终结果。"
    : isOutcomeUnknown && !/上游返回 503|站内积分结算失败|回复保存到会话时失败/u.test(failure) ? "模型连接中断，未收到完整回复。" : failure;
  // Some historical clients appended the transport error to the model text.
  // Only strip that exact recorded suffix, preserving any real partial answer.
  const errorOffset = !isUser && failure ? visibleText.lastIndexOf(failure) : -1;
  const replyText = errorOffset >= 0 && /^[*。\s]*(?:已保留已接收内容。)?[*\s]*$/u.test(visibleText.slice(errorOffset + failure.length))
    ? visibleText.slice(0, errorOffset).replace(/(?:\s*---\s*)?[*⚠\s]+$/u, "").trimEnd()
    : visibleText;
  const hasVisibleText = Boolean(replyText.trim());
  const petDirector = !isUser && hasStoryboardPromptPush && isPetDirector(agentId) ? agentId : undefined;
  const hasVisibleOutput = Boolean(hasVisibleText || message.images?.length || message.generatedImages?.length);
  const hasSummary = !isUser && Boolean(message.reasoningContent?.trim());
  const status = !isUser && !failure ? (
    <span className="chat-progress-row">
      <span
        role="status"
        aria-live={message.isStreaming ? "polite" : "off"}
        data-testid="chat-output-status"
        data-state={message.isStreaming ? "streaming" : hasVisibleOutput ? "completed" : "empty"}
      >
        {message.isStreaming ? (
          <><Loader2 size={15} className="motion-safe:animate-spin" aria-hidden="true" />{message.streamStatus || "智能体正在准备回复"}</>
        ) : hasVisibleOutput ? (
          <><CheckCircle2 size={14} aria-hidden="true" />已完成</>
        ) : "等待输出"}
      </span>
      {message.isStreaming && !hasVisibleOutput && !!message.timestamp && (
        <ChatWaitElapsed key={message.id} startedAt={message.timestamp} />
      )}
    </span>
  ) : null;
  const sendFeedback = async () => {
    if (feedbackInFlight.current || feedback.state === "received") return;
    feedbackInFlight.current = true;
    setFeedback({ state: "sending" });
    try {
      const receipt = await reportChatReplyIssue({
        messageId: message.id,
        conversationId,
        outcome: isOutcomeUnknown ? "unknown" : "failed",
      });
      setFeedback(receipt ? { state: "received", receipt } : { state: "failed" });
    } catch {
      setFeedback({ state: "failed" });
    } finally {
      feedbackInFlight.current = false;
    }
  };
  const handleCopy = async () => {
    const ok = await copyToClipboard(extractPureText(visibleText));
    if (ok) {
      setCopied(true);
      toast.success("已复制");
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error("复制失败，请手动复制");
    }
  };

  const handleCopyMarkdown = async () => {
    try {
      let raw = visibleText;
      raw = raw.replace(/^:::[\w\u4e00-\u9fff]+(?:\s+.*)?\s*$/gm, '');
      raw = raw.replace(/^:::\s*$/gm, '');
      raw = raw.replace(/<think[^>]*>[\s\S]*?<\/think>/gi, '');
      raw = raw.replace(/\n{3,}/g, '\n\n').trim();
      const ok = await copyToClipboard(raw);
      if (ok) {
        setCopied(true);
        toast.success("已复制 Markdown 源码");
        setTimeout(() => setCopied(false), 2000);
      } else {
        toast.error("复制失败");
      }
    } catch {
      toast.error("复制失败");
    }
  };

  const handleReadAloud = () => {
    if (!window.speechSynthesis) {
      toast.error("当前浏览器不支持语音朗读");
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const plainText = visibleText
      .replace(/!\[.*?\]\(.*?\)/g, '')
      .replace(/\[([^\]]*)\]\(.*?\)/g, '$1')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/[#*_~>|`-]/g, '')
      .replace(/\n{2,}/g, '。')
      .replace(/\n/g, '，')
      .trim();
    if (!plainText) return;
    const utterance = new SpeechSynthesisUtterance(plainText);
    utterance.lang = 'zh-CN';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
    setIsSpeaking(true);
  };

  useEffect(() => {
    return () => {
      if (isSpeaking) window.speechSynthesis.cancel();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [localStyle, setLocalStyle] = useState<OutputStyle>(outputStyle ?? {});
  useEffect(() => { setLocalStyle(outputStyle ?? {}); }, [outputStyle]);

  const updateStyle = (patch: Partial<OutputStyle>) => {
    const next = { ...localStyle, ...patch };
    setLocalStyle(next);
    onStyleChange?.(next);
  };

  const body = <StreamingContentWrapper text={replyText} messageId={message.id} isUser={isUser} outputStyle={!hasStoryboardPromptPush && showFormatBar ? localStyle : outputStyle} fontSize={fontSize} isStreaming={message.isStreaming} hasReasoning={hasSummary} responseFormat={responseFormat} agentId={agentId} />;
  return (
    <article
      onClickCapture={event => {
        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest('[data-video-task-send]');
        if (!button || !event.currentTarget.contains(button)) return;
        event.preventDefault(); event.stopPropagation();
        if (message.isStreaming) { toast.info("请等待当前回复完整输出后推送。"); return; }
        if (promptPushTarget !== "video") { toast.error("推送目标无效，请管理员重新选择。"); return; }
        const wrapper = button.closest('.code-block-wrapper');
        const wrappers = Array.from(event.currentTarget.querySelectorAll('.code-block-wrapper'));
        const index = wrapper ? wrappers.indexOf(wrapper) : -1;
        if (index >= 0) videoHandoffRef.current?.send(index, wrapper?.querySelector('code')?.textContent || '');
      }}
      className={cn(
      "chat-message-row flex w-full flex-col px-1 py-2 group/message",
      !skipEntryAnimation && "msg-animate",
      isUser ? "chat-message-row-user" : "chat-message-row-assistant",
      isUser && (isLongUserPaste ? "items-end pl-6 md:pl-12" : "items-end pl-28"),
      )}
      data-message-role={isUser ? "user" : "assistant"}
      data-stream-entry-animation={skipEntryAnimation ? "off" : "on"}
      aria-label={isUser ? "你的消息" : `${message.agentName || "智能体"}的回复`}
    >
      {!isUser && (
        <div className="chat-message-identity chat-message-identity-assistant" data-testid="chat-message-role-label">
          <Avatar className="chat-message-identity-avatar">
            <AvatarImage
              src={resolveAgentAvatarUrl(message.agentId || primaryAgentId, message.agentName, message.agentIconUrl)}
              alt=""
            />
            <AvatarFallback className="bg-[var(--chat-sheet-strong)] text-[9px] text-[var(--chat-text)]">
              {(message.agentName || "AI").slice(0, 2)}
            </AvatarFallback>
          </Avatar>
          <span>{message.agentName || "智能体"}</span>
        </div>
      )}

      <div className={cn(
        "chat-message-bubble relative break-words",
        isUser
          ? cn("chat-message-bubble-user text-[var(--foreground)] text-[15px] leading-normal", isLongUserPaste ? "w-full max-w-[1120px]" : "max-w-[85%]")
          : isFailed
            ? "chat-message-bubble-assistant chat-message-bubble-failed text-[var(--foreground)] w-full"
            : cn(
              "chat-message-bubble-assistant text-[var(--foreground)] w-full",
              message.isStreaming && !hasSummary && hasVisibleText && "chat-message-bubble-streaming"
            )
      )}>
        {hasSummary ? (
          <ReasoningBlock content={message.reasoningContent!}
            status={status}
            isThinking={!!message.isStreaming && !hasVisibleText && !message.reasoningComplete && !failure}
            interrupted={isFailed || isOutcomeUnknown || /\[(?:已终止|已停止接收)/u.test(visibleText)} />
        ) : status}

        {(hasVisibleText || (!failure && !hasSummary)) && (
          petDirector && !message.isStreaming && !failure && !processingInBackground
            ? <PetDirectorReply message={message} messages={allMessages} agentId={petDirector}
                conversationId={conversationId} ownerUserId={ownerUserId} fontSize={fontSize}>{body}</PetDirectorReply>
            : body
        )}

        {message.images && message.images.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {message.images.map((imgKey, i) => (
              <MessageImage key={`msgimg-${i}`} value={imgKey} index={i} />
            ))}
          </div>
        )}

        {/* 生图模型输出画廊 */}
        {message.generatedImages && message.generatedImages.length > 0 && (
          <ImageGallery
            images={message.generatedImages}
            prompt={visibleText}
            isGenerating={!!message.isStreaming && message.generatedImages.length === 0}
          />
        )}
      </div>

      {failure && !(stoppedLocally && processingInBackground) && (
        <div className="chat-message-state" role={stoppedLocally ? "status" : "alert"} data-testid="chat-message-status" data-state={stoppedLocally ? "stopped" : "network-error"}>
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorLabel}</span>
          {canRetrySafely && <button type="button" className="chat-message-state-action" onClick={onRetry}>
            {isUser ? "重新发送" : "重新生成"}
          </button>}
        </div>
      )}

      {/* AI message action bar */}
      {!isUser && !message.isStreaming && (hasVisibleText || isFailed) && (
        <div className="chat-message-actions chat-message-actions-assistant flex items-center gap-1 mt-2 ml-0.5 flex-wrap">
          {!failure && <>
          <button onClick={handleCopyMarkdown} className={cn("chat-message-action p-1 rounded-md transition-colors", copied ? "text-green-500 bg-green-500/10" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)]")} title={copied ? "已复制 Markdown 源码" : "复制 Markdown 源码"} aria-label={copied ? "已复制 Markdown 源码" : "复制 Markdown 源码"}>
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button onClick={handleReadAloud} className={cn("chat-message-action p-1 rounded-md transition-colors", isSpeaking ? "text-[var(--primary)] bg-[var(--primary)]/10" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)]")} title={isSpeaking ? "停止朗读" : "朗读"} aria-label={isSpeaking ? "停止朗读" : "朗读回复"}>
            {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => { onDelete?.(); }} className="chat-message-action p-1 rounded-md text-[var(--muted-foreground)] hover:text-red-500 hover:bg-red-500/10 transition-colors" title="删除" aria-label="删除回复">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {(onRetry || onContinue) && (
            <button
              onClick={onContinue || onRetry}
              className="chat-message-action p-1 rounded-md transition-colors text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)]"
              title={onContinue ? "继续回复" : "重新生成"}
              aria-label={onContinue ? "继续回复" : "重新生成"}
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />
          {!hasStoryboardPromptPush && <button onClick={() => setShowFormatBar(!showFormatBar)} className={cn("chat-message-action p-1 rounded-md transition-colors", showFormatBar ? "text-[var(--primary)] bg-[var(--primary)]/10" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)]")} title="格式调节" aria-label="调节回复格式">
            <Palette className="w-3.5 h-3.5" />
          </button>}
          {petDirector ? null : promptPushTarget ? (
            <VideoPromptHandoff ref={videoHandoffRef} message={message} conversationId={conversationId} ownerUserId={ownerUserId}
              preferredTarget={promptPushTarget} agentId={agentId} />
          ) : <span role="status" className="text-[11px] text-[var(--muted-foreground)]">推送目标无效，请管理员重新选择</span>}
          </>}
          {isFailed && (
            <>
              <button
                type="button"
                onClick={() => void sendFeedback()}
                disabled={feedback.state === "sending" || feedback.state === "received"}
                aria-label="反馈本次回复问题"
                aria-describedby={feedbackScopeDescription}
                className="chat-message-action ml-1 px-2 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-60"
              >
                {feedback.state === "sending" ? "反馈发送中" : feedback.state === "received" ? "已收到反馈" : feedback.state === "failed" ? "重试反馈" : "反馈此问题"}
              </button>
              <span id={feedbackScopeDescription} className="text-xs text-[var(--muted-foreground)]">
                仅发送故障状态和定位编号
              </span>
              {feedback.state === "failed" && <span role="status" className="text-xs text-[var(--muted-foreground)]">未能确认反馈已送达，可重试。</span>}
              {feedback.state === "received" && <button
                type="button"
                aria-label={`复制回执 ${feedback.receipt.slice(0, 8)}`}
                title={feedback.receipt}
                className="chat-message-action text-xs underline underline-offset-2"
                onClick={async () => {
                  if (await copyToClipboard(feedback.receipt)) toast.success("已复制反馈回执");
                  else toast.error("复制失败，请从回执编号手动复制");
                }}
              >回执 {feedback.receipt.slice(0, 8)}</button>}
            </>
          )}
        </div>
      )}

      {/* Format toolbar */}
      {!isUser && !hasStoryboardPromptPush && showFormatBar && !message.isStreaming && message.content && (
        <div className="mt-1 ml-1 p-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/80 backdrop-blur-sm space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">行高</span>
              <select value={localStyle.lineHeight ?? 1.8} onChange={e => updateStyle({ lineHeight: parseFloat(e.target.value) })} className="h-5 px-1 rounded text-[10px] bg-[var(--muted)] border-none">
                <option value={1.4}>1.4</option><option value={1.6}>1.6</option><option value={1.8}>1.8</option><option value={2.0}>2.0</option><option value={2.2}>2.2</option><option value={2.4}>2.4</option>
              </select>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">字体</span>
              <select value={localStyle.fontFamily ?? 'system'} onChange={e => updateStyle({ fontFamily: e.target.value as 'system' | 'serif' | 'monospace' })} className="h-5 px-1 rounded text-[10px] bg-[var(--muted)] border-none">
                <option value="system">系统</option><option value="serif">宋体</option><option value="monospace">等宽</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">段距</span>
              <select value={localStyle.paragraphSpacing ?? 16} onChange={e => updateStyle({ paragraphSpacing: parseInt(e.target.value) })} className="h-5 px-1 rounded text-[10px] bg-[var(--muted)] border-none">
                <option value={8}>8px</option><option value={12}>12px</option><option value={16}>16px</option><option value={20}>20px</option><option value={24}>24px</option><option value={32}>32px</option>
              </select>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">缩进</span>
              <button onClick={() => updateStyle({ firstLineIndent: !localStyle.firstLineIndent })} className={cn("w-5 h-5 rounded flex items-center justify-center text-[10px] transition-colors", localStyle.firstLineIndent ? "bg-[var(--primary)]/20 text-[var(--primary)]" : "bg-[var(--muted)]")}>
                {localStyle.firstLineIndent ? "✓" : "—"}
              </button>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">分割线</span>
              <select value={localStyle.dividerStyle ?? 'none'} onChange={e => updateStyle({ dividerStyle: e.target.value as 'none' | 'solid' | 'dashed' | 'dotted' })} className="h-5 px-1 rounded text-[10px] bg-[var(--muted)] border-none">
                <option value="none">无</option><option value="solid">实线</option><option value="dashed">虚线</option><option value="dotted">点线</option>
              </select>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">对齐</span>
              <select value={localStyle.textAlign ?? 'left'} onChange={e => updateStyle({ textAlign: e.target.value as 'left' | 'center' | 'justify' })} className="h-5 px-1 rounded text-[10px] bg-[var(--muted)] border-none">
                <option value="left">左</option><option value="center">中</option><option value="justify">两端</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">标题色</span>
              <input type="color" value={localStyle.headingColor ?? '#165DFF'} onChange={e => updateStyle({ headingColor: e.target.value })} className="w-5 h-5 rounded cursor-pointer border-0" />
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[var(--text-secondary)]">标签</span>
              {(localStyle.tags ?? []).map((tag, i) => (
                <span key={i} className="px-1.5 py-0 rounded text-[9px] text-white cursor-pointer hover:opacity-80" style={{ backgroundColor: tag.color || 'var(--primary)' }} onClick={() => { const newTags = [...(localStyle.tags ?? [])]; newTags.splice(i, 1); updateStyle({ tags: newTags }); }} title="点击移除">
                  {tag.text}
                </span>
              ))}
              <button onClick={() => { const text = prompt('标签文字'); if (text?.trim()) { updateStyle({ tags: [...(localStyle.tags ?? []), { text: text.trim(), color: '#165DFF' }] }); } }} className="w-5 h-5 rounded flex items-center justify-center bg-[var(--primary)]/15 text-[var(--primary)] text-[12px] hover:bg-[var(--primary)]/25" title="添加标签">+</button>
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1 border-t border-[var(--border)]">
            <button onClick={() => { onSaveStyleAsTemplate?.(); setShowFormatBar(false); toast.success('已保存为该智能体的默认样式'); }} className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--primary)] text-white hover:opacity-90 transition-opacity">
              <Save className="w-3 h-3" /> 存为模板
            </button>
            <button onClick={() => { setLocalStyle({}); onStyleChange?.({}); toast.success('已重置为默认样式'); }} className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--primary)] transition-colors">
              <RotateCw className="w-3 h-3" /> 重置
            </button>
            <button onClick={() => setShowFormatBar(false)} className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-[var(--muted-foreground)] hover:text-[var(--primary)] transition-colors ml-auto">
              收起
            </button>
          </div>
        </div>
      )}

      {/* User message action bar */}
      {isUser && message.content && (
        <div className="chat-message-actions chat-message-actions-user flex items-center gap-0.5 mt-1 mr-1">
          <button onClick={handleCopy} className="chat-message-action p-1.5 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)] transition-colors" title={copied ? "已复制" : "复制"} aria-label={copied ? "已复制" : "复制你的消息"}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </button>
          <button onClick={() => { onDelete?.(); }} className="chat-message-action p-1.5 rounded-md text-[var(--muted-foreground)] hover:text-red-500 hover:bg-red-500/10 transition-colors" title="删除" aria-label="删除你的消息">
            <Trash2 className="w-4 h-4" />
          </button>
          <button onClick={() => { onEdit?.(message.content); }} className="chat-message-action p-1.5 rounded-md text-[var(--muted-foreground)] hover:text-[var(--primary)] hover:bg-[var(--primary)]/10 transition-colors" title="改写" aria-label="改写你的消息">
            <Pencil className="w-4 h-4" />
          </button>
        </div>
      )}
    </article>
  );
});

export { MessageBubble };
export type { ChatMessage };
