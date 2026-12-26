"use client";

import { useEffect, useRef, useState } from "react";

import { Clapperboard } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/contexts/app-context";
import {
  saveAgentWorkbenchHandoffForNewWindow,
} from "@/lib/agent-workbench-handoff";
import { readBrowserWorkbenchIdentity } from "@/lib/workbench-user-storage";
import type { Message } from "@/types/coze";
import { useVerifiedStoryboardMessage, verifyStoryboardMessageReferenceAssets } from "./storyboard-verified-message";
import styles from "./structured-storyboard-handoff.module.css";
import { buildCurrentChatStoryboardPromptDetail } from "@/lib/chat-storyboard-prompt-draft";
import { resolveAgentPromptPushTarget, type AgentPromptPushTarget } from "@/lib/storyboard-prompt-push-capability";

type DraftMessage = Pick<Message, "id" | "role" | "content" | "isStreaming" | "streamStatus" | "error" | "agentId">;

export function StructuredStoryboardHandoff({ message, conversationId, ownerUserId, required = false, preferredTarget = "storyboard-workbench", expectedAgentId, onDone }: {
  message: DraftMessage;
  conversationId?: string;
  ownerUserId?: string;
  required?: boolean;
  preferredTarget?: AgentPromptPushTarget;
  expectedAgentId?: string;
  onDone?: () => void;
}) {
  const { state } = useApp();

  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const stateRef = useRef(state); stateRef.current = state;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const verified = useVerifiedStoryboardMessage(message, conversationId, ownerUserId);
  const source = state.conversations.find(item => item.id === conversationId);
  const sourceAgentId = message.agentId || source?.agentId;
  const sourceAgent = state.agents.find(item => item.id === sourceAgentId || item.botId === sourceAgentId);
  const manualChoice = preferredTarget === "video" && Boolean(onDone);
  const detail = verified.detail ?? (manualChoice && sourceAgent
    ? buildCurrentChatStoryboardPromptDetail(message, source?.messages, sourceAgentId, sourceAgent.outputStyle, true) : null);
  const report = (text: string) => { if (onDone) toast.error(text); else setNotice(text); };
  const unavailable = message.isStreaming
    ? "回复正在生成，请等待完整分镜包。"
    : busy ? "正在导入提示词。" : !detail
      ? (manualChoice ? "分镜编排需要完整的生图和视频提示词。只有视频提示词时，请选择推送到视频制作。" : verified.unavailableReason)
      : !conversationId || !ownerUserId || !state.auth.isAuthenticated || state.auth.user?.id !== ownerUserId
        ? "账号或会话未就绪，请重新打开当前账号的回复。"
        : "";

  const handleImport = async () => {
    if (busyRef.current || unavailable || !detail || !ownerUserId || !conversationId) {
      report(unavailable || "当前分镜包不可用。");
      return;
    }
    // Re-read current original bytes and owner on click; rendered eligibility is not authority.
    const identity = readBrowserWorkbenchIdentity();
    const conversation = state.conversations.find(item => item.id === conversationId);
    const current = conversation?.messages.find(item => item.id === message.id);
    const agentId = current?.agentId || conversation?.agentId;
    const agent = state.agents.find(item => item.id === agentId || item.botId === agentId);
    if (!state.auth.isAuthenticated || state.auth.user?.id !== ownerUserId
      || identity?.userId !== ownerUserId || state.activeConversationId !== conversationId
      || !agent || (expectedAgentId && expectedAgentId !== agentId)
      || resolveAgentPromptPushTarget(agentId, agent.outputStyle) !== preferredTarget) {
      report("账号或会话已变化，请重新打开当前账号的回复后操作。");
      return;
    }
    const currentDetail = current && buildCurrentChatStoryboardPromptDetail(current, conversation?.messages, agentId, agent.outputStyle, manualChoice);
    if (!currentDetail || currentDetail.commit_key !== detail.commit_key || current?.content !== message.content) {
      report("回复内容或状态已变化，请重新检查当前消息的完整分镜包。");
      return;
    }
    // noopener in the feature string returns null even when a tab opens.
    // Open a same-origin blank first, sever its opener, then navigate so actual
    // popup blocking can be distinguished without reporting false failures.
    const opened = window.open("about:blank", "_blank");
    if (!opened) {
      report("浏览器拦截了新窗口，请允许弹出窗口后重试。");
      return;
    }
    opened.opener = null;
    busyRef.current = true; setBusy(true);
    try {
      const ready = await verifyStoryboardMessageReferenceAssets(currentDetail, identity);
      const latest = stateRef.current;
      const latestConversation = latest.conversations.find(item => item.id === conversationId);
      const latestMessage = latestConversation?.messages.find(item => item.id === message.id);
      const latestAgentId = latestMessage?.agentId || latestConversation?.agentId;
      const latestAgent = latest.agents.find(item => item.id === latestAgentId || item.botId === latestAgentId);
      const latestDetail = latestMessage && buildCurrentChatStoryboardPromptDetail(latestMessage, latestConversation?.messages, latestAgentId, latestAgent?.outputStyle, manualChoice);
      if (!mounted.current || !latest.auth.isAuthenticated || latest.activeConversationId !== conversationId || latest.auth.user?.id !== ownerUserId || latestMessage?.content !== current.content
        || latestAgentId !== agentId || !latestDetail || JSON.stringify(latestDetail) !== JSON.stringify(currentDetail)
        || !latestAgent || resolveAgentPromptPushTarget(latestAgentId, latestAgent.outputStyle) !== preferredTarget
        || readBrowserWorkbenchIdentity()?.token !== identity.token) throw new Error("账号、会话或回复已变化，请重新确认后操作。");
      const handoff = saveAgentWorkbenchHandoffForNewWindow(ready, "storyboard-workbench", "/");
      if (!handoff) throw new Error("草稿交接未能写入浏览器会话，已停止跳转。未生成、未扣费。");
      opened.location.replace(`/storyboard-workbench?entry=agent&handoff=storyboard&autoImport=1&handoffId=${encodeURIComponent(handoff.handoff_id)}`);
    } catch (error) {
      opened.close();
      report(error instanceof Error ? error.message : "三视图核验或交接失败，请稍后重试。");
    } finally { busyRef.current = false; setBusy(false); }
  };

  if (!required && unavailable) return null;

  if (onDone) return (
    <button type="button" role="menuitem" aria-disabled={busy} title={unavailable || "按分段导入生图和视频提示词"}
      className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-[var(--muted)] focus-visible:bg-[var(--muted)]"
      onClick={() => { if (!busyRef.current) void handleImport().finally(onDone); }}>
      <Clapperboard className="h-4 w-4" aria-hidden="true" />推送到分镜编排
    </button>
  );

  return (
    <div className={styles.handoff} data-testid="chat-storyboard-draft-handoff">
      <button type="button" className={styles.action} onClick={handleImport} disabled={Boolean(unavailable)} title={unavailable || undefined}>推送至分镜工作台</button>
      <p className={styles.notice}>{unavailable || (detail?.phase === "draft" ? "将完整双提示词作为草稿导入，保留原接收卡和分段；核对后逐项生成。" : detail?.phase === "planned" ? "一次导入角色与全部分镜提示词；在工作台确认角色图片后继续制作。导入不生成、不扣费。" : "将当前消息的完整分镜包导入工作台，不生成、不扣费。")}</p>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
    </div>
  );
}
