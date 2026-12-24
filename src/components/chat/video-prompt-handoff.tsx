"use client";

import { forwardRef, useId, useImperativeHandle, useRef, useState } from 'react';
import { ChevronDown, LayoutGrid, Video } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/contexts/app-context';
import { readBrowserWorkbenchIdentity } from '@/lib/workbench-user-storage';
import { StructuredStoryboardHandoff } from './structured-storyboard-handoff';
import { resolveAgentPromptPushTarget, type AgentPromptPushTarget } from '@/lib/storyboard-prompt-push-capability';
import { buildChatVideoPromptTransfer } from '@/lib/chat-video-prompt-transfer';
import { dispatchVideoTaskTransfer } from '@/lib/video-task-transfer';
import { isChatPromptDeliveryMessageReady } from '@/lib/chat-prompt-delivery-state';
import type { Message } from '@/types/coze';

export interface VideoPromptHandoffHandle { send(codeBlockIndex?: number, expectedCodeText?: string): void }
type DraftMessage = Pick<Message, 'id' | 'role' | 'content' | 'isStreaming' | 'error' | 'streamStatus'>;

export const VideoPromptHandoff = forwardRef<VideoPromptHandoffHandle, {
  message: DraftMessage; conversationId?: string; ownerUserId?: string;
  preferredTarget: AgentPromptPushTarget; agentId?: string;
}>(function VideoPromptHandoff({ message, conversationId, ownerUserId, preferredTarget, agentId: expectedAgentId }, ref) {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  // Keep the verification component alive while a popup steals focus.
  const [visited, setVisited] = useState(false);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const latest = useRef(state); latest.current = state;
  const dispatched = useRef(false);
  const send = (codeBlockIndex?: number, expectedCodeText?: string) => {
    if (dispatched.current) return;
    const currentState = latest.current;
    const identity = readBrowserWorkbenchIdentity();
    const conversation = currentState.conversations.find(item => item.id === conversationId);
    const current = conversation?.messages.find(item => item.id === message.id);
    const agentId = current?.agentId || conversation?.agentId;
    const agent = currentState.agents.find(item => item.id === agentId || item.botId === agentId);
    if (!ownerUserId || !conversationId || !identity || identity.userId !== ownerUserId
      || !currentState.auth.isAuthenticated || currentState.auth.user?.id !== ownerUserId
      || currentState.activeConversationId !== conversationId || !current || current.role !== 'assistant'
      || !isChatPromptDeliveryMessageReady(current) || current.content !== message.content) {
      toast.error('账号、会话或回复已变化，请重新打开当前完整回复后推送。'); return;
    }
    if (!agent || (expectedAgentId && agentId !== expectedAgentId)
      || resolveAgentPromptPushTarget(agentId, agent.outputStyle) !== preferredTarget
      || (codeBlockIndex !== undefined && preferredTarget !== 'video')) {
      toast.error('智能体推送目标已变化，请刷新当前回复后操作。'); return;
    }
    try {
      const payload = buildChatVideoPromptTransfer(current.content, codeBlockIndex, expectedCodeText, agent.id);
      if (!payload) { toast.info('请先生成完整视频提示词，检查分段编号是否连续、每段是否都有视频提示词。'); return; }
      if (!dispatchVideoTaskTransfer({ ...payload, ownerUserId, handoffId: crypto.randomUUID() })) {
        toast.error('草稿交接未能写入，未跳转，请稍后重试。'); return;
      }
      dispatched.current = true;
      toast.success(`已推送 ${payload.items.length} 条视频提示词草稿`);
      window.location.assign('/video');
    } catch (error) { toast.error(error instanceof Error ? error.message : '推送失败，请手动复制提示词。'); }
  };
  useImperativeHandle(ref, () => ({ send }));
  const close = () => { setOpen(false); toggle.current?.focus(); };
  const video = <button type="button" role="menuitem"
    className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-[var(--muted)] focus-visible:bg-[var(--muted)]"
    onClick={() => { close(); send(); }}>
    <Video className="h-4 w-4" aria-hidden="true" />推送到视频制作
  </button>;
  const storyboard = visited && <StructuredStoryboardHandoff message={message} conversationId={conversationId}
    ownerUserId={ownerUserId} expectedAgentId={expectedAgentId} preferredTarget={preferredTarget} required onDone={close} />;
  return <div className="relative" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'ArrowDown' ? index + 1 : (index < 0 ? items.length - 1 : index - 1);
      items[(next + items.length) % items.length]?.focus();
    }
    if (event.key === 'Escape' && open) {
      setOpen(false);
      toggle.current?.focus();
    }
  }}>
    <button ref={toggle} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={panelId} title="创作工具" aria-label="创作工具"
      className="chat-message-action inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
      onClick={() => { setVisited(true); setOpen(value => !value); }}>
      <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
      <ChevronDown className={open ? "h-3 w-3 rotate-180" : "h-3 w-3"} aria-hidden="true" />
    </button>
    <div id={panelId} hidden={!open} role="menu" aria-label="推送提示词"
      className="absolute left-0 top-full z-20 mt-1 w-max rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-md">
      {preferredTarget === 'video' ? <>{video}{storyboard}</> : <>{storyboard}{video}</>}
    </div>
  </div>;
});
